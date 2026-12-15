// Publishes an event: saves it, lets each platform act on it, and saves every platform's result.
const crypto = require('crypto');
const db = require('../db');
const { createGmail, createSlack, holdAccess, releaseAccess, removeAccess } = require('../connectors/mockPlatforms');

// Platforms that create an account for every new hire.
const PLATFORMS_FOR_EVENT = {
  Hired: [
    { name: 'Google Workspace', run: createGmail },
    { name: 'Slack', run: createSlack },
  ],
};
const HIRE_PLATFORMS = PLATFORMS_FOR_EVENT.Hired.map(platform => platform.name);

// Events that change accounts the employee already has.
const ACCESS_CHANGES = {
  'Leave started':     (platform, employee) => holdAccess(platform, employee, 'On Leave'),
  'Leave ended':       (platform, employee) => releaseAccess(platform, employee, 'On Leave'),
  'Access restricted': (platform, employee) => holdAccess(platform, employee, 'Restricted'),
  'Access restored':   (platform, employee) => releaseAccess(platform, employee, 'Restricted'),
  Exited:              (platform, employee) => removeAccess(platform, employee),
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
//   Pending = no platform has processed it yet (for example an exit whose last working day has not come)
//   Success = every platform succeeded
//   Failed  = at least one platform failed (platform_results says which one and why)

// Publishes an event and runs it straight away.
// onlyPlatform: give a platform name to change just that one (used when IT restricts a tool).
function publishEvent(type, employee, userId, onlyPlatform = null) {
  const eventId = saveEvent(type, employee, userId);
  runPlatforms(eventId, type, employee, onlyPlatform);
  return eventId;
}

// Saves the event as Pending. details are kept with it, e.g. { last_working_day: '2026-12-31' }.
function saveEvent(type, employee, userId, details = {}) {
  return db.prepare(`INSERT INTO events (event_uid, type, employee_id, payload, created_by, overall_status)
    VALUES (?, ?, ?, ?, ?, 'Pending')`)
    .run(crypto.randomUUID(), type, employee.id, JSON.stringify({ name: employee.full_name, ...details }), userId)
    .lastInsertRowid;
}

// Lets each platform act on the event, and saves every result.
function runPlatforms(eventId, type, employee, onlyPlatform = null) {
  const platforms = platformsFor(type, employee, onlyPlatform);
  // Nothing handles this event, so it stays Pending. (A leaver without any accounts is simply finished.)
  if (platforms.length === 0 && type !== 'Exited') return;

  const saveResult = db.prepare('INSERT INTO platform_results (event_id, platform, status, message) VALUES (?, ?, ?, ?)');
  for (const platform of platforms) {
    const result = runOne(platform, type, employee);
    saveResult.run(eventId, platform.name, result.ok ? 'Success' : 'Failed', result.ok ? null : result.message);
  }
  finishEvent(eventId, type, employee);
}

// Runs one platform. Returns { ok: true } or { ok: false, message }.
function runOne(platform, type, employee) {
  let result;
  try {
    result = platform.run(employee);
  } catch (err) {
    // An unexpected error counts as a failure of that platform, so the event never gets stuck.
    result = { ok: false, message: `${platform.name} error: ${err.message}` };
  }
  // If Gmail worked for a new hire, the new address becomes their work email.
  if (result.ok && type === 'Hired' && platform.name === 'Google Workspace') {
    db.prepare('UPDATE employees SET work_email = ? WHERE id = ?').run(result.identifier, employee.id);
  }
  return result;
}

// Works out the overall status from the saved results, and updates the employee if everything worked:
// a new hire becomes Active and a leaver becomes Exited only when ALL their platforms succeeded.
function finishEvent(eventId, type, employee) {
  const failed = db.prepare("SELECT COUNT(*) AS n FROM platform_results WHERE event_id = ? AND status <> 'Success'").get(eventId).n;
  db.prepare('UPDATE events SET overall_status = ? WHERE id = ?').run(failed ? 'Failed' : 'Success', eventId);

  const newStatus = { Hired: 'Active', Exited: 'Exited' }[type];
  if (!failed && newStatus) db.prepare('UPDATE employees SET status = ? WHERE id = ?').run(newStatus, employee.id);
}

// ---------- Retry ----------

// These events undo each other, so an old one must not be retried after a newer one.
// Example: pausing failed, the person came back from leave, and a retry would pause them again.
const PAIRS = [['Leave started', 'Leave ended'], ['Access restricted', 'Access restored']];

// The platforms of an event that IT can retry now: the result is Failed and no newer change replaced it.
function retryablePlatforms(event) {
  const failed = db.prepare("SELECT platform FROM platform_results WHERE event_id = ? AND status = 'Failed'").all(event.id).map(r => r.platform);
  const pair = PAIRS.find(types => types.includes(event.type));
  if (!pair) return failed;

  const isReplaced = db.prepare(`
    SELECT 1 FROM events ev JOIN platform_results r ON r.event_id = ev.id
    WHERE ev.id > ? AND ev.employee_id = ? AND r.platform = ? AND ev.type IN (?, ?)`);
  const isRemoved = db.prepare("SELECT 1 FROM mock_accounts WHERE employee_id = ? AND platform = ? AND status = 'Removed'");
  return failed.filter(platform =>
    !isReplaced.get(event.id, event.employee_id, platform, ...pair) && !isRemoved.get(event.employee_id, platform));
}

// Runs one failed platform again. The platforms that worked are not touched.
// The caller must check retryablePlatforms() first.
function retryPlatform(event, platformName, userId) {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(event.employee_id);
  const platform = platformsFor(event.type, employee, platformName).find(p => p.name === platformName);
  const before = db.prepare('SELECT * FROM platform_results WHERE event_id = ? AND platform = ?').get(event.id, platformName);

  // All or nothing, so a crash can never leave a new account without its result
  return db.transaction(() => {
    const result = runOne(platform, event.type, employee);
    const status = result.ok ? 'Success' : 'Failed';
    const message = result.ok ? null : result.message;

    db.prepare(`INSERT INTO retries (event_id, platform, failed_message, failed_at, status, message, done_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(event.id, platformName, before.message, before.processed_at, status, message, userId);
    db.prepare("UPDATE platform_results SET status = ?, message = ?, processed_at = datetime('now') WHERE id = ?")
      .run(status, message, before.id);
    finishEvent(event.id, event.type, employee);
    return { status, message };
  })();
}

module.exports = { publishEvent, saveEvent, runPlatforms, retryablePlatforms, retryPlatform, HIRE_PLATFORMS };
