// A manager's own team: the employees whose manager is this manager (nobody else's).
const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { listAccounts, employeeForUser } = require('../services/accessService');

// GET /api/team?search=tha&status=Active
router.get('/', requireRole('manager'), (req, res) => {
  const me = employeeForUser(req.session.user.id);
  if (!me) return res.json([]);   // this login is not linked to an employee, so it has no team

  const search = req.query.search || '';
  const status = req.query.status || '';
  const members = db.prepare(`
    SELECT id, full_name, position, team, date_of_joining, status FROM employees
    WHERE manager_id = ? AND full_name LIKE ? AND (? = '' OR status = ?)
    ORDER BY full_name`).all(me.id, `%${search}%`, status, status);

  const getLatestEvent = db.prepare('SELECT type, created_at, overall_status FROM events WHERE employee_id = ? ORDER BY id DESC LIMIT 1');
  res.json(members.map(member => ({
    ...member,
    accounts: listAccounts(member.id),
    latestEvent: getLatestEvent.get(member.id) || null,
  })));
});

module.exports = router;
