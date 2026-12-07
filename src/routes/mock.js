// Testing helpers: list the accounts the mock platforms created, and switch a mock platform to fail on purpose.
const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');

// GET /api/mock/accounts
router.get('/accounts', requireRole('hr', 'it'), (req, res) => {
  res.json(db.prepare('SELECT platform, identifier, channels, status, employee_id FROM mock_accounts ORDER BY id').all());
});

// GET /api/mock/settings
router.get('/settings', requireRole('it'), (req, res) => {
  res.json(db.prepare('SELECT * FROM mock_settings').all());
});

// POST /api/mock/Slack/fail   body: { "fail": true }
router.post('/:platform/fail', requireRole('it'), (req, res) => {
  const platform = req.params.platform;
  const fail = Boolean(req.body && req.body.fail);

  // Only the platforms listed in mock_settings exist ('Google Workspace', 'Slack', 'GitHub', 'Payroll')
  const known = db.prepare('SELECT 1 FROM mock_settings WHERE platform = ?').get(platform);
  if (!known) return res.status(400).json({ error: `Unknown platform "${platform}"` });

  db.prepare('UPDATE mock_settings SET fail_on = ? WHERE platform = ?').run(fail ? 1 : 0, platform);
  res.json({ platform, fail });
});

module.exports = router;
