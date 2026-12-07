const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');

// GET /api/dashboard  (how many events there are, in total and per status)
router.get('/', requireRole('it'), (req, res) => {
  const countEvents = status => db.prepare('SELECT COUNT(*) AS n FROM events WHERE overall_status = ?').get(status).n;
  res.json({
    total: db.prepare('SELECT COUNT(*) AS n FROM events').get().n,
    successful: countEvents('Success'),
    failed: countEvents('Failed'),
    pending: countEvents('Pending'),
  });
});

module.exports = router;
