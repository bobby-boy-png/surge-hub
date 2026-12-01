const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');

router.get('/', requireRole('it'), (req, res) => {
  const count = s => db.prepare('SELECT COUNT(*) AS n FROM events WHERE overall_status = ?').get(s).n;
  res.json({
    total: db.prepare('SELECT COUNT(*) AS n FROM events').get().n,
    successful: count('Success'), failed: count('Failed'), pending: count('Pending'),
  });
});

module.exports = router;
