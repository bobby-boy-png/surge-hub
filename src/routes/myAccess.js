// An employee's own accounts. There is no ID in the address, so nobody can ask for someone else's.
const router = require('express').Router();
const { requireRole } = require('../middleware');
const { HIRE_PLATFORMS } = require('../services/eventService');
const { listAccounts, employeeForUser } = require('../services/accessService');

// GET /api/my-access
router.get('/', requireRole('employee'), (req, res) => {
  const me = employeeForUser(req.session.user.id);
  if (!me) return res.status(404).json({ error: 'Your login is not linked to an employee record. Please contact HR.' });

  // Every new hire should have these tools, so one without an account is shown as "Not ready"
  const accounts = listAccounts(me.id);
  const tools = HIRE_PLATFORMS.map(platform =>
    accounts.find(a => a.platform === platform) || { platform, identifier: null, channels: null, status: 'Not ready' });

  const { full_name, position, team, manager, status } = me;
  res.json({ employee: { full_name, position, team, manager, status }, tools });
});

module.exports = router;
