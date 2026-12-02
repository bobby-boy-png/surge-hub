// Publishes an event and lets each connector act on it, then saves every result.
const crypto = require('crypto');
const db = require('../db');
const platforms = require('../connectors/mockPlatforms');

// Which platforms handle which event (Sprint 1: only 'Hired')
const HANDLERS = { 'Hired': ['Google Workspace', 'Slack'] };

// What overall_status means:
//   Pending = no platform has processed this event yet (it is saved as Pending first, and it stays
//             Pending if no platform handles this event type yet, e.g. 'Exited' before Sprint 2)
//   Success = every platform that handles it succeeded
//   Failed  = at least one platform failed (see platform_results for which one and why)
function publishEvent(type, employee, userId) {
  const uid = crypto.randomUUID();                       // unique ID so a repeat can be ignored later
  const eventId = db.prepare(
    "INSERT INTO events (event_uid, type, employee_id, payload, created_by, overall_status) VALUES (?,?,?,?,?, 'Pending')"
  ).run(uid, type, employee.id, JSON.stringify({ name: employee.full_name }), userId).lastInsertRowid;

  const saveResult = db.prepare('INSERT INTO platform_results (event_id, platform, status, message) VALUES (?,?,?,?)');
  const results = [];
  for (const platform of HANDLERS[type] || []) {
    let r;
    try {
      r = platforms[platform].create(employee);
    } catch (err) {
      // An unexpected error in a connector counts as a failure of that platform, so the event never gets stuck.
      r = { ok: false, message: `${platform} error: ${err.message}` };
    }
    saveResult.run(eventId, platform, r.ok ? 'Success' : 'Failed', r.ok ? null : r.message);
    results.push({ platform, ok: r.ok, identifier: r.identifier });
  }

  if (results.length === 0) return eventId;              // nothing processed it: stays Pending

  const allOk = results.every(r => r.ok);
  db.prepare('UPDATE events SET overall_status = ? WHERE id = ?').run(allOk ? 'Success' : 'Failed', eventId);

  if (type === 'Hired') {
    // New hire status rule: Active as soon as ALL accounts are created; otherwise stays Pending.
    const gmail = results.find(r => r.platform === 'Google Workspace' && r.ok);
    db.prepare('UPDATE employees SET status = ?, work_email = COALESCE(?, work_email) WHERE id = ?')
      .run(allOk ? 'Active' : 'Pending', gmail ? gmail.identifier : null, employee.id);
  }
  return eventId;
}

module.exports = { publishEvent };
