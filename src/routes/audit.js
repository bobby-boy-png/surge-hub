// The audit trail for Security: who did what, when, to which tool, and the result.
const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { isRealDate } = require('../dates');

// Every row of the audit trail, before filtering. It has three parts:
//   1. What was recorded but has no tool: an exit that HR recorded, or an event no tool has processed yet.
//   2. The FIRST result of each tool. If IT retried it, that first result was a failure, and the
//      retries table still has its message and time.
//   3. Each retry by IT.
// Access is removed on the last working day, so for 'Exited' the time is when the tool was processed.
const ALL_ROWS = `
  SELECT 1 AS part, ev.id AS row_id, ev.id AS event_id, ev.employee_id, ev.created_by AS done_by, ev.created_at AS time,
    CASE WHEN ev.type = 'Exited' THEN 'Exit recorded' ELSE ev.type END AS type, NULL AS platform,
    CASE WHEN ev.type = 'Exited' THEN 'Success' ELSE ev.overall_status END AS result, NULL AS message
  FROM events ev
  WHERE ev.type = 'Exited' OR NOT EXISTS (SELECT 1 FROM platform_results r WHERE r.event_id = ev.id)
  UNION ALL
  SELECT 2, r.id, ev.id, ev.employee_id, ev.created_by,
    CASE WHEN ev.type = 'Exited' THEN COALESCE(first.failed_at, r.processed_at) ELSE ev.created_at END,
    ev.type, r.platform,
    CASE WHEN first.id IS NULL THEN r.status ELSE 'Failed' END,
    CASE WHEN first.id IS NULL THEN r.message ELSE first.failed_message END
  FROM platform_results r
  JOIN events ev ON ev.id = r.event_id
  LEFT JOIN retries first ON first.id = (SELECT MIN(id) FROM retries WHERE event_id = r.event_id AND platform = r.platform)
  UNION ALL
  SELECT 3, t.id, ev.id, ev.employee_id, t.done_by, t.created_at, ev.type || ' (retry)', t.platform, t.status, t.message
  FROM retries t
  JOIN events ev ON ev.id = t.event_id`;

// Reads the filters from the address, e.g. ?search=tha&platform=Slack&type=Hired&from=2026-12-01&to=2026-12-31
// Returns { error } if a date is wrong, otherwise { rows }.
// The database stores times in UTC. tz is the viewer's time difference in minutes (from the browser),
// so that "from" and "to" mean days in the viewer's own time zone.
function findRows(query) {
  const text = value => (typeof value === 'string' ? value.trim() : '');
  const search = text(query.search);
  const platform = text(query.platform);
  const type = text(query.type);
  const from = text(query.from);
  const to = text(query.to);
  const tz = Number.isInteger(Number(query.tz)) ? Number(query.tz) : 0;

  if ((from && !isRealDate(from)) || (to && !isRealDate(to))) return { error: 'Please enter a real date' };
  if (from && to && from > to) return { error: 'The "from" date must not be after the "to" date' };

  const rows = db.prepare(`
    SELECT a.event_id, datetime(a.time, @shift) AS time, u.email AS done_by,
      e.id AS employee_id, e.full_name AS employee, a.type, a.platform, a.result, a.message
    FROM (${ALL_ROWS}) a
    JOIN employees e ON e.id = a.employee_id
    LEFT JOIN users u ON u.id = a.done_by
    WHERE (@search = '' OR instr(lower(e.full_name), lower(@search)) > 0 OR CAST(e.id AS TEXT) = @search)
      AND (@platform = '' OR a.platform = @platform)
      AND (@type = '' OR a.type = @type)
      AND (@from = '' OR date(a.time, @shift) >= @from)
      AND (@to = '' OR date(a.time, @shift) <= @to)
    ORDER BY a.time DESC, a.event_id DESC, a.part DESC, a.row_id`)
    .all({ search, platform, type, from, to, shift: `${tz} minutes` });
  return { rows };
}

// GET /api/audit   (the filtered rows, plus the event types to choose from)
router.get('/', requireRole('security'), (req, res) => {
  const { error, rows } = findRows(req.query);
  if (error) return res.status(400).json({ error });
  const types = db.prepare(`SELECT DISTINCT type FROM (${ALL_ROWS}) ORDER BY type`).all().map(row => row.type);
  res.json({ rows, types });
});

// GET /api/audit/export.csv   (the same filters, so the file has exactly the rows on the screen)
router.get('/export.csv', requireRole('security'), (req, res) => {
  const { error, rows } = findRows(req.query);
  if (error) return res.status(400).json({ error });
  const lines = [['Event ID', 'Time', 'Done by', 'Employee ID', 'Employee', 'Event', 'Tool', 'Result', 'Error message']];
  for (const r of rows) {
    lines.push([r.event_id, r.time, r.done_by, r.employee_id, r.employee, r.type, r.platform, r.result, r.message]);
  }
  res.attachment('audit-trail.csv').type('text/csv; charset=utf-8');
  // '\uFEFF' at the start tells Excel the file is UTF-8, so names with accents are shown correctly
  res.send('\uFEFF' + lines.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n');
});

// Puts a value safely in a CSV cell.
function csvCell(value) {
  let text = String(value ?? '');
  // Excel runs a cell that starts with = + - or @ as a formula. A leading ' makes it plain text.
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

module.exports = router;
