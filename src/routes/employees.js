const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { publishEvent } = require('../services/eventService');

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
    SELECT e.id, e.full_name, e.position, e.team, e.status, e.work_email, m.full_name AS manager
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

// POST /api/employees  (add a new hire: validate, save as Pending, publish the Hired event)
router.post('/', requireRole('hr'), (req, res) => {
  const { full_name, position, team, manager_id, date_of_joining } = req.body;
  const errors = {};
  if (!full_name) errors.full_name = 'Required';
  if (!position) errors.position = 'Required';
  if (!team) errors.team = 'Required';
  if (!manager_id) errors.manager_id = 'Required';
  if (!date_of_joining) errors.date_of_joining = 'Required';
  if (Object.keys(errors).length) return res.status(400).json({ errors });   // nothing saved, no event

  const id = db.prepare(`INSERT INTO employees (full_name, position, team, manager_id, date_of_joining, status)
    VALUES (?,?,?,?,?, 'Pending')`).run(full_name, position, team, manager_id, date_of_joining).lastInsertRowid;
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  const eventId = publishEvent('Hired', employee, req.session.user.id);
  res.status(201).json({ id, eventId });
});

// TODO (Sprint 1): PUT /api/employees/:id to edit position, team, manager and date of joining.

module.exports = router;
