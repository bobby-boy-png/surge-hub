const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');

// GET /api/dashboard  (how many events there are, in total and per status)
router.get('/', requireRole('it'), (req, res) => {
  function countEvents(status) {
    return db.prepare('SELECT COUNT(*) AS n FROM events WHERE overall_status = ?').get(status).n;
  }

  res.json({
    total: db.prepare('SELECT COUNT(*) AS n FROM events').get().n,
    successful: countEvents('Success'),
    failed: countEvents('Failed'),
    pending: countEvents('Pending'),
  });
});

// GET /api/dashboard/alerts  (failures IT still has to look at: leavers who still have access first, then newest first)
// A failure is left out once the same change has worked later for that person and platform,
// when the failure was pausing accounts for leave and the leave has since ended,
// or when the person has left and that access is gone.
router.get('/alerts', requireRole('it'), (req, res) => {
  res.json(db.prepare(`
    SELECT ev.id, ev.type, ev.created_at, e.full_name AS employee, r.platform, r.message
    FROM platform_results r
    JOIN events ev ON ev.id = r.event_id
    JOIN employees e ON e.id = ev.employee_id
    WHERE r.status = 'Failed' AND NOT EXISTS (
      SELECT 1 FROM platform_results r2
      JOIN events ev2 ON ev2.id = r2.event_id
      WHERE ev2.id > ev.id AND ev2.employee_id = ev.employee_id
        AND r2.platform = r.platform AND r2.status = 'Success'
        AND (ev2.type = ev.type OR ev2.type = 'Exited' OR (ev.type = 'Leave started' AND ev2.type = 'Leave ended')))
    ORDER BY ev.type = 'Exited' DESC, r.id DESC`).all());
});

module.exports = router;
