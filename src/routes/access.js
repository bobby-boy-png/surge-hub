// IT can block (restrict) one tool for one employee, and allow it again.
const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { publishEvent } = require('../services/eventService');
const { listAccounts } = require('../services/accessService');
const { exitOf } = require('../services/exitService');

// GET /api/access   (every account that still exists, with the employee's name)
router.get('/', requireRole('it'), (req, res) => {
  const getEmployee = db.prepare('SELECT full_name, team FROM employees WHERE id = ?');
  const accounts = listAccounts().filter(account => account.status !== 'Removed');
  res.json(accounts.map(account => ({ ...account, ...getEmployee.get(account.employee_id) })));
});

// POST /api/access/5   body: { "platform": "Slack", "restricted": true }   (false = allow it again)
router.post('/:employeeId', requireRole('it'), (req, res) => {
  const { platform, restricted } = req.body || {};
  if (typeof restricted !== 'boolean') return res.status(400).json({ error: '"restricted" must be true or false' });

  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(req.params.employeeId);
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const findAccount = () => listAccounts(employee.id).find(a => a.platform === platform && a.status !== 'Removed');
  const account = findAccount();
  if (!account) return res.status(404).json({ error: `${employee.full_name} has no account on this tool` });
  if ((account.status === 'Restricted') === restricted) {
    return res.status(409).json({ error: restricted ? 'This access is already restricted' : 'This access is not restricted' });
  }

  const exit = exitOf(employee.id);
  if (!restricted && exit && exit.state !== 'Scheduled') {
    return res.status(409).json({ error: `${employee.full_name} has left, so their access cannot be given back` });
  }

  const eventId = publishEvent(restricted ? 'Access restricted' : 'Access restored', employee, req.session.user.id, platform);
  const result = db.prepare('SELECT status, message FROM platform_results WHERE event_id = ?').get(eventId);
  res.json({ eventId, result: result.status, message: result.message, status: findAccount().status });
});

module.exports = router;
