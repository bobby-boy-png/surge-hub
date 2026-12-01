// Testing helpers: switch a mock platform to fail on purpose, and list the accounts the mocks created.
const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');

router.get('/accounts', requireRole('hr', 'it'), (req, res) =>
  res.json(db.prepare('SELECT platform, identifier, channels, status, employee_id FROM mock_accounts ORDER BY id').all()));

router.get('/settings', requireRole('it'), (req, res) => res.json(db.prepare('SELECT * FROM mock_settings').all()));

// POST /api/mock/Slack/fail  body: { "fail": true }
router.post('/:platform/fail', requireRole('it'), (req, res) => {
  db.prepare('UPDATE mock_settings SET fail_on = ? WHERE platform = ?').run(req.body.fail ? 1 : 0, req.params.platform);
  res.json({ platform: req.params.platform, fail: !!req.body.fail });
});

module.exports = router;
