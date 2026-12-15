const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { publishEvent } = require('../services/eventService');
const { slackChannel } = require('../connectors/mockPlatforms');
const { recordExit, exitOf } = require('../services/exitService');
const { isRealDate } = require('../dates');

// GET /api/employees/managers
// Anyone who is Active can be chosen as a manager (for example an HR Executive can manage HR staff).
router.get('/managers', requireRole('hr'), (req, res) => {
  const managers = db.prepare(`
    SELECT id, full_name, position, team FROM employees
    WHERE status = 'Active'
    ORDER BY full_name`).all();
  res.json(managers);
});

// GET /api/employees?search=tha&status=Pending
router.get('/', requireRole('hr'), (req, res) => {
  const search = req.query.search || '';
  const status = req.query.status || '';
  const employees = db.prepare(`
    SELECT e.id, e.full_name, e.position, e.team, e.status, e.work_email, e.date_of_joining, m.full_name AS manager
    FROM employees e
    LEFT JOIN employees m ON m.id = e.manager_id
    WHERE e.full_name LIKE ? AND (? = '' OR e.status = ?)
    ORDER BY e.id`).all(`%${search}%`, status, status);
  res.json(employees);
});

// GET /api/employees/:id  (details, latest event and the result for each platform, and their exit if they are leaving)
router.get('/:id', requireRole('hr'), (req, res) => {
  const employee = db.prepare(`
    SELECT e.*, m.full_name AS manager
    FROM employees e
    LEFT JOIN employees m ON m.id = e.manager_id
    WHERE e.id = ?`).get(req.params.id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const latestEvent = db.prepare('SELECT * FROM events WHERE employee_id = ? ORDER BY id DESC LIMIT 1').get(employee.id) || null;
  let results = [];
  if (latestEvent) {
    results = db.prepare('SELECT platform, status, message FROM platform_results WHERE event_id = ?').all(latestEvent.id);
  }
  res.json({ employee, latestEvent, results, exit: exitOf(employee.id) });
});

// POST /api/employees  (add a new hire: check the form, save as Pending, publish the Hired event)
router.post('/', requireRole('hr'), (req, res) => {
  const { errors, values } = checkEmployeeForm(req.body);
  if (hasErrors(errors)) return res.status(400).json({ errors });   // nothing saved, no event

  const existing = findSamePerson(values.full_name, values.team, values.date_of_joining, null);
  if (existing) {
    return res.status(409).json({
      error: `${values.full_name} is already in the system (employee ${existing.id}) with the same team and joining date. No new record was created.`,
    });
  }

  const id = db.prepare(`INSERT INTO employees (full_name, position, team, manager_id, date_of_joining, status)
    VALUES (?, ?, ?, ?, ?, 'Pending')`)
    .run(values.full_name, values.position, values.team, values.manager_id, values.date_of_joining)
    .lastInsertRowid;

  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  const eventId = publishEvent('Hired', employee, req.session.user.id);
  res.status(201).json({ id, eventId });
});

// PUT /api/employees/:id  (HR edits position, team, manager and date of joining)
// The full name cannot be changed, because the Gmail, Slack, ... accounts are named after it.
// Sprint 1 only updates the employee record: a new team does not change their Slack channel yet (Sprint 2).
router.put('/:id', requireRole('hr'), (req, res) => {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });
  if (employee.status === 'Exited') {
    return res.status(409).json({ error: `${employee.full_name} has left the company, so their details cannot be changed.` });
  }

  // Same checks as adding a hire. The name always comes from the record, so it never changes.
  const { errors, values } = checkEmployeeForm({ ...req.body, full_name: employee.full_name });
  if (!errors.manager_id) {
    if (values.manager_id === employee.id) {
      errors.manager_id = 'An employee cannot be their own manager';
    } else if (reportsTo(values.manager_id, employee.id)) {
      errors.manager_id = 'This person reports to this employee, so they cannot also be their manager';
    }
  }
  if (hasErrors(errors)) return res.status(400).json({ errors });   // nothing changed

  const clash = findSamePerson(employee.full_name, values.team, values.date_of_joining, employee.id);
  if (clash) {
    return res.status(409).json({ error: `Employee ${clash.id} already has the same name, team and joining date. Nothing was changed.` });
  }

  db.prepare('UPDATE employees SET position = ?, team = ?, manager_id = ?, date_of_joining = ? WHERE id = ?')
    .run(values.position, values.team, values.manager_id, values.date_of_joining, employee.id);

  // Tell the page which fields really changed, so it can show e.g. "Position, Team updated."
  const fields = ['position', 'team', 'manager_id', 'date_of_joining'];
  const changed = fields.filter(field => String(employee[field]) !== String(values[field]));
  res.json({ id: employee.id, changed });
});

// POST /api/employees/:id/leave   body: { "action": "start" } or { "action": "end" }
// Their status changes straight away. Their accounts are paused during leave and work again afterwards.
router.post('/:id/leave', requireRole('hr'), (req, res) => {
  const action = req.body && req.body.action;
  if (action !== 'start' && action !== 'end') return res.status(400).json({ error: 'The action must be "start" or "end"' });

  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const needed = action === 'start' ? 'Active' : 'On Leave';
  if (employee.status !== needed) {
    return res.status(409).json({ error: `${employee.full_name} is ${employee.status}. Leave can only ${action} for someone who is ${needed}.` });
  }

  // Their access is being removed, so leave must not give any of it back
  const exit = exitOf(employee.id);
  if (exit && exit.state !== 'Scheduled') {
    return res.status(409).json({ error: `${employee.full_name} has left, so their leave cannot be changed.` });
  }

  const newStatus = action === 'start' ? 'On Leave' : 'Active';
  db.prepare('UPDATE employees SET status = ? WHERE id = ?').run(newStatus, employee.id);
  const eventId = publishEvent(action === 'start' ? 'Leave started' : 'Leave ended', employee, req.session.user.id);
  res.json({ id: employee.id, status: newStatus, eventId });
});

// POST /api/employees/:id/exit   body: { "last_working_day": "2026-12-31" }
// Only records the exit. Their access is removed on the last working day (see exitService.js).
router.post('/:id/exit', requireRole('hr'), (req, res) => {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.id);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  if (employee.status !== 'Active' && employee.status !== 'On Leave') {
    return res.status(409).json({ error: `${employee.full_name} is ${employee.status}. Only someone who is Active or On Leave can exit.` });
  }
  if (exitOf(employee.id)) return res.status(409).json({ error: `An exit is already recorded for ${employee.full_name}.` });

  const lastDay = cleanText(req.body && req.body.last_working_day);
  let error = null;
  if (!lastDay) error = 'Required';
  else if (!isRealDate(lastDay)) error = 'Must be a real date in YYYY-MM-DD format';
  else if (lastDay < employee.date_of_joining) error = 'Cannot be before the date of joining';
  if (error) return res.status(400).json({ errors: { last_working_day: error } });

  recordExit(employee, lastDay, req.session.user.id);
  res.json({ id: employee.id, exit: exitOf(employee.id) });
});

// ---------- Helpers ----------

function hasErrors(errors) {
  return Object.keys(errors).length > 0;
}

// Trims text. Anything that is missing or not text becomes ''.
function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// Checks the employee form (used when adding and when editing).
// Returns { errors, values }: errors is empty when everything is fine, values holds the cleaned-up data.
function checkEmployeeForm(body = {}) {
  const values = {
    full_name: cleanText(body.full_name),
    position: cleanText(body.position),
    team: cleanText(body.team),
    date_of_joining: cleanText(body.date_of_joining),
    manager_id: Number(body.manager_id),
  };
  const errors = {};

  if (!values.full_name) errors.full_name = 'Required';
  if (!values.position) errors.position = 'Required';

  if (!values.team) errors.team = 'Required';
  else if (!slackChannel(values.team)) errors.team = 'Must contain at least one letter or number';

  if (!values.date_of_joining) errors.date_of_joining = 'Required';
  else if (!isRealDate(values.date_of_joining)) errors.date_of_joining = 'Must be a real date in YYYY-MM-DD format';

  if (body.manager_id === undefined || body.manager_id === null || body.manager_id === '') {
    errors.manager_id = 'Required';
  } else if (!Number.isInteger(values.manager_id) || values.manager_id < 1) {
    errors.manager_id = 'Not a valid manager';
  } else {
    const manager = db.prepare('SELECT status FROM employees WHERE id = ?').get(values.manager_id);
    if (!manager) errors.manager_id = 'This manager does not exist';
    else if (manager.status === 'Exited') errors.manager_id = 'This manager has left the company';
  }

  return { errors, values };
}

// Finds another employee with the same name, team and joining date (upper/lower case ignored),
// so the same person is never added twice. exceptId skips the employee being edited.
function findSamePerson(fullName, team, dateOfJoining, exceptId) {
  return db.prepare(`SELECT id FROM employees
    WHERE LOWER(full_name) = LOWER(?) AND LOWER(team) = LOWER(?) AND date_of_joining = ? AND id IS NOT ?`)
    .get(fullName, team, dateOfJoining, exceptId);
}

// True if `personId` reports to `bossId`, directly or further down the chain.
function reportsTo(personId, bossId) {
  const getManager = db.prepare('SELECT manager_id FROM employees WHERE id = ?');
  let current = personId;
  for (let steps = 0; current && steps < 1000; steps++) {   // 1000 = safety limit in case old data already has a loop
    if (current === bossId) return true;
    const row = getManager.get(current);
    current = row ? row.manager_id : null;
  }
  return false;
}

module.exports = router;
