// Publishes an event: saves it, lets each platform act on it, and saves every platform's result.
const crypto = require('crypto');
const db = require('../db');
const { createGmail, createSlack, holdAccess, releaseAccess } = require('../connectors/mockPlatforms');

// Platforms that create an account for every new hire.
const PLATFORMS_FOR_EVENT = {
  Hired: [
    { name: 'Google Workspace', run: createGmail },
    { name: 'Slack', run: createSlack },
  ],
};
const HIRE_PLATFORMS = PLATFORMS_FOR_EVENT.Hired.map(platform => platform.name);

// Events that block or unblock accounts the employee already has.
const ACCESS_CHANGES = {
  'Leave started':     (platform, employee) => holdAccess(platform, employee, 'On Leave'),
  'Leave ended':       (platform, employee) => releaseAccess(platform, employee, 'On Leave'),
  'Access restricted': (platform, employee) => holdAccess(platform, employee, 'Restricted'),
  'Access restored':   (platform, employee) => releaseAccess(platform, employee, 'Restricted'),
};

// The platforms that must act on an event, each as { name, run }.
function platformsFor(type, employee, onlyPlatform) {
  const change = ACCESS_CHANGES[type];
  if (!change) return PLATFORMS_FOR_EVENT[type] || [];
  return db.prepare("SELECT DISTINCT platform FROM mock_accounts WHERE employee_id = ? AND status = 'Active'").all(employee.id)
    .filter(account => !onlyPlatform || account.platform === onlyPlatform)
    .map(account => ({ name: account.platform, run: person => change(account.platform, person) }));
}

// overall_status of an event:
//   Pending = no platform has processed it (for example an event type no platform handles yet, like 'Exited')
//   Success = every platform succeeded
//   Failed  = at least one platform failed (platform_results says which one and why)
// onlyPlatform: give a platform name to change just that one (used when IT restricts a tool).
function publishEvent(type, employee, userId, onlyPlatform = null) {
  const eventId = db.prepare(`INSERT INTO events (event_uid, type, employee_id, payload, created_by, overall_status)
    VALUES (?, ?, ?, ?, ?, 'Pending')`)
    .run(crypto.randomUUID(), type, employee.id, JSON.stringify({ name: employee.full_name }), userId)
    .lastInsertRowid;

  const platforms = platformsFor(type, employee, onlyPlatform);
  if (platforms.length === 0) return eventId;   // nothing handles this event, so it stays Pending

  const saveResult = db.prepare('INSERT INTO platform_results (event_id, platform, status, message) VALUES (?, ?, ?, ?)');
  let allOk = true;
  let workEmail = null;

  for (const platform of platforms) {
    let result;
    try {
      result = platform.run(employee);
    } catch (err) {
      // An unexpected error counts as a failure of that platform, so the event never gets stuck.
      result = { ok: false, message: `${platform.name} error: ${err.message}` };
    }

    if (result.ok) {
      saveResult.run(eventId, platform.name, 'Success', null);
      if (platform.name === 'Google Workspace') workEmail = result.identifier;
    } else {
      saveResult.run(eventId, platform.name, 'Failed', result.message);
      allOk = false;
    }
  }

  db.prepare('UPDATE events SET overall_status = ? WHERE id = ?').run(allOk ? 'Success' : 'Failed', eventId);

  if (type === 'Hired') {
    // A new hire becomes Active only when ALL their accounts were created; otherwise they stay Pending.
    // If Gmail worked, the new address becomes their work email.
    db.prepare('UPDATE employees SET status = ?, work_email = COALESCE(?, work_email) WHERE id = ?')
      .run(allOk ? 'Active' : 'Pending', workEmail, employee.id);
  }
  return eventId;
}

module.exports = { publishEvent, HIRE_PLATFORMS };
