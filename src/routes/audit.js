// The audit trail for Security: who did what, when, to which tool, and the result.
const router = require('express').Router();
const db = require('../db');
const { requireRole } = require('../middleware');
const { isRealDate } = require('../dates');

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

  // One row per tool. An event that no tool has processed still gets one row, with no tool.
  const rows = db.prepare(`
    SELECT ev.id AS event_id, datetime(ev.created_at, @shift) AS time, u.email AS done_by,
      e.id AS employee_id, e.full_name AS employee, ev.type, r.platform,
      COALESCE(r.status, ev.overall_status) AS result, r.message
    FROM events ev
    JOIN employees e ON e.id = ev.employee_id
    LEFT JOIN users u ON u.id = ev.created_by
    LEFT JOIN platform_results r ON r.event_id = ev.id
    WHERE (@search = '' OR instr(lower(e.full_name), lower(@search)) > 0 OR CAST(e.id AS TEXT) = @search)
      AND (@platform = '' OR r.platform = @platform)
      AND (@type = '' OR ev.type = @type)
      AND (@from = '' OR date(ev.created_at, @shift) >= @from)
      AND (@to = '' OR date(ev.created_at, @shift) <= @to)
    ORDER BY ev.id DESC, r.id`)
    .all({ search, platform, type, from, to, shift: `${tz} minutes` });
  return { rows };
}

// GET /api/audit   (the filtered rows, plus the event types to choose from)
router.get('/', requireRole('security'), (req, res) => {
  const { error, rows } = findRows(req.query);
  if (error) return res.status(400).json({ error });
  const types = db.prepare('SELECT DISTINCT type FROM events ORDER BY type').all().map(row => row.type);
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
