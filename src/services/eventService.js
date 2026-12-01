// Publishes an event and lets each connector act on it, then saves every result.
const crypto = require('crypto');
const db = require('../db');
const platforms = require('../connectors/mockPlatforms');

// Which platforms handle which event (Sprint 1: only 'Hired')
const HANDLERS = { 'Hired': ['Google Workspace', 'Slack'] };

function publishEvent(type, employee, userId) {
  const uid = crypto.randomUUID();                       // unique ID so a repeat can be ignored later
  const eventId = db.prepare(
    'INSERT INTO events (event_uid, type, employee_id, payload, created_by) VALUES (?,?,?,?,?)'
  ).run(uid, type, employee.id, JSON.stringify({ name: employee.full_name }), userId).lastInsertRowid;

  const saveResult = db.prepare('INSERT INTO platform_results (event_id, platform, status, message) VALUES (?,?,?,?)');
  const results = [];
  for (const platform of HANDLERS[type] || []) {
    const r = platforms[platform].create(employee);
    saveResult.run(eventId, platform, r.ok ? 'Success' : 'Failed', r.ok ? null : r.message);
    results.push({ platform, ok: r.ok, identifier: r.identifier });
  }

  const allOk = results.length > 0 && results.every(r => r.ok);
  db.prepare('UPDATE events SET overall_status = ? WHERE id = ?').run(allOk ? 'Success' : 'Failed', eventId);

  if (type === 'Hired') {
    const gmail = results.find(r => r.platform === 'Google Workspace' && r.ok);
    db.prepare('UPDATE employees SET status = ?, work_email = COALESCE(?, work_email) WHERE id = ?')
      .run(allOk ? 'Active' : 'Pending', gmail ? gmail.identifier : null, employee.id);
  }
  return eventId;
}

module.exports = { publishEvent };
