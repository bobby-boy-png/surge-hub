const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');

// GET /api/events?status=Failed   (event log, newest first)
router.get('/', requireRole('it'), (req, res) => {
  const status = req.query.status || '';
  const events = db.prepare(`
    SELECT ev.id, ev.type, ev.created_at, ev.overall_status, e.full_name AS employee
    FROM events ev
    JOIN employees e ON e.id = ev.employee_id
    WHERE (? = '' OR ev.overall_status = ?)
    ORDER BY ev.id DESC`).all(status, status);
  res.json(events);
});

// GET /api/events/:id   (the event, plus the result and error message for each platform)
router.get('/:id', requireRole('it'), (req, res) => {
  const event = db.prepare(`
    SELECT ev.*, e.full_name AS employee
    FROM events ev
    JOIN employees e ON e.id = ev.employee_id
    WHERE ev.id = ?`).get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const results = db.prepare('SELECT platform, status, message FROM platform_results WHERE event_id = ?').all(event.id);
  res.json({ event, results });
});

// TODO (Sprint 2): POST /api/events/:id/retry  -> re-run only the failed platforms.

module.exports = router;
