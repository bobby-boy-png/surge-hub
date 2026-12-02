const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { publishEvent } = require('../services/eventService');
const { slackChannel } = require('../connectors/mockPlatforms');

// GET /api/employees/managers
router.get('/managers', requireRole('hr'), (req, res) => {
  const rows = db.prepare(`
    SELECT DISTINCT e.id, e.full_name, e.position, e.team
    FROM employees e
    LEFT JOIN users u ON u.employee_id = e.id
    WHERE e.status = 'Active'
      AND (
        u.role = 'manager'
        OR LOWER(e.position) LIKE '%manager%'
        OR EXISTS (SELECT 1 FROM employees report WHERE report.manager_id = e.id)
      )
    ORDER BY e.full_name`).all();
  res.json(rows);
});

// GET /api/employees?search=tha&status=Pending
router.get('/', requireRole('hr'), (req, res) => {
  const { search = '', status = '' } = req.query;
  const rows = db.prepare(`
    SELECT e.id, e.full_name, e.position, e.team, e.status, e.work_email, e.date_of_joining, m.full_name AS manager
    FROM employees e LEFT JOIN employees m ON m.id = e.manager_id
    WHERE e.full_name LIKE ? AND (? = '' OR e.status = ?)
    ORDER BY e.id`).all(`%${search}%`, status, status);
  res.json(rows);
});

// GET /api/employees/:id  (details, latest event and the result for each platform)
router.get('/:id', requireRole('hr'), (req, res) => {
  const emp = db.prepare(`SELECT e.*, m.full_name AS manager FROM employees e
    LEFT JOIN employees m ON m.id = e.manager_id WHERE e.id = ?`).get(req.params.id);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  const event = db.prepare('SELECT * FROM events WHERE employee_id = ? ORDER BY id DESC LIMIT 1').get(emp.id);
  const results = event ? db.prepare('SELECT platform, status, message FROM platform_results WHERE event_id = ?').all(event.id) : [];
  res.json({ employee: emp, latestEvent: event || null, results });
});

// Returns the text with spaces trimmed, or '' if it is missing or not text.
const clean = value => (typeof value === 'string' ? value.trim() : '');

// True if text is a real calendar date written as YYYY-MM-DD (so "2026-02-30" and "banana" are rejected).
function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === text;
}

// Checks the employee form. Used by POST now and by the PUT (edit) route later.
// Returns { errors, values }: errors is empty when everything is fine, values holds the trimmed data.
function validateEmployee(body) {
  body = body || {};
  const values = {
    full_name: clean(body.full_name),
    position: clean(body.position),
    team: clean(body.team),
    date_of_joining: clean(body.date_of_joining),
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

// POST /api/employees  (add a new hire: validate, save as Pending, publish the Hired event)
router.post('/', requireRole('hr'), (req, res) => {
  const { errors, values: v } = validateEmployee(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ errors });   // nothing saved, no event

  // Block adding the same person twice (same name, team and joining date; name and team ignore upper/lower case).
  const existing = db.prepare(`SELECT id FROM employees
    WHERE LOWER(full_name) = LOWER(?) AND LOWER(team) = LOWER(?) AND date_of_joining = ?`)
    .get(v.full_name, v.team, v.date_of_joining);
  if (existing) return res.status(409).json({
    error: `${v.full_name} is already in the system (employee ${existing.id}) with the same team and joining date. No new record was created.`,
  });

  const id = db.prepare(`INSERT INTO employees (full_name, position, team, manager_id, date_of_joining, status)
    VALUES (?,?,?,?,?, 'Pending')`).run(v.full_name, v.position, v.team, v.manager_id, v.date_of_joining).lastInsertRowid;
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  const eventId = publishEvent('Hired', employee, req.session.user.id);
  res.status(201).json({ id, eventId });
});

// TODO (Sprint 1): PUT /api/employees/:id to edit position, team, manager and date of joining.
// Use validateEmployee(req.body) for the checks, the same way POST does.

module.exports = router;
