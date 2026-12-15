// Offboarding: HR records an exit now, and the person's access is removed on their last working day.
// The exit is an 'Exited' event. The last working day is kept in the event's payload.
const db = require('../db');
const { today } = require('../dates');
const { saveEvent, runPlatforms } = require('./eventService');
const { listAccounts } = require('./accessService');

// Saves the exit. If the last working day is today or earlier, access is removed straight away.
function recordExit(employee, lastWorkingDay, userId) {
  const eventId = saveEvent('Exited', employee, userId, { last_working_day: lastWorkingDay });
  processDueExits();
  return eventId;
}

// Removes access for everyone whose last working day has come.
// server.js runs this when the app starts and then every hour.
function processDueExits(date = today()) {
  const due = db.prepare(`
    SELECT id, employee_id FROM events
    WHERE type = 'Exited' AND overall_status = 'Pending' AND json_extract(payload, '$.last_working_day') <= ?
    ORDER BY id`).all(date);

  for (const event of due) {
    const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(event.employee_id);
    try {
      // A transaction saves everything or nothing, so a crash can never leave an exit half done
      db.transaction(() => runPlatforms(event.id, 'Exited', employee))();
    } catch (err) {
      console.error(`Could not process exit event ${event.id}:`, err);   // it is tried again next time
    }
  }
}

// The exit of one employee, or null if there is none. state is:
//   Scheduled                 = recorded, but the last working day has not come yet
//   Access Removal Incomplete = at least one tool could not be removed
//   Access removed            = everything is gone
// The state is worked out from the results each time, so nobody can clear the warning by hand.
function exitOf(employeeId) {
  const event = db.prepare(`
    SELECT id, overall_status, json_extract(payload, '$.last_working_day') AS last_working_day
    FROM events WHERE employee_id = ? AND type = 'Exited' ORDER BY id DESC LIMIT 1`).get(employeeId);
  if (!event) return null;

  const platforms = db.prepare('SELECT platform, status, message, processed_at FROM platform_results WHERE event_id = ? ORDER BY id').all(event.id);
  const state = { Pending: 'Scheduled', Failed: 'Access Removal Incomplete', Success: 'Access removed' }[event.overall_status];
  return {
    eventId: event.id,
    lastWorkingDay: event.last_working_day,
    state,
    platforms,
    stillHasAccess: platforms.filter(p => p.status === 'Failed').map(p => p.platform),
  };
}

// Everyone who has left or is leaving, for Security. The ones with a problem come first.
function listLeavers() {
  const people = db.prepare(`
    SELECT id, full_name, position, team, status FROM employees
    WHERE status = 'Exited' OR id IN (SELECT employee_id FROM events WHERE type = 'Exited')
    ORDER BY id DESC`).all();

  const leavers = people.map(person => ({ ...person, ...(exitOf(person.id) || exitWithoutEvent(person.id)) }));
  const order = ['Access Removal Incomplete', 'Scheduled', 'Access removed'];
  return leavers.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
}

// Someone marked Exited without an exit event (for example old data): look at their accounts instead
function exitWithoutEvent(employeeId) {
  const open = listAccounts(employeeId).filter(account => account.status !== 'Removed').map(account => account.platform);
  return {
    eventId: null, lastWorkingDay: null, platforms: [], stillHasAccess: open,
    state: open.length ? 'Access Removal Incomplete' : 'Access removed',
  };
}

module.exports = { recordExit, processDueExits, exitOf, listLeavers };
