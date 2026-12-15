// Mock versions of the real platforms (Gmail and Slack).
// Each create function returns { ok: true, identifier } or { ok: false, message }.
// A platform fails on purpose when its switch in the mock_settings table is set to 1.
const db = require('../db');

function isSwitchedToFail(platform) {
  const setting = db.prepare('SELECT fail_on FROM mock_settings WHERE platform = ?').get(platform);
  return setting !== undefined && setting.fail_on === 1;
}

// Turns a full name into a safe account name: "Sachini Rathnayake" -> "sachini.rathnayake".
function accountName(fullName) {
  const name = fullName
    .normalize('NFD').replace(/[̀-ͯ]/g, '')   // remove accents: é -> e
    .toLowerCase()
    .replace(/[^a-z0-9 .-]/g, '')                       // keep only letters, digits, spaces, dots and hyphens
    .trim()
    .replace(/\s+/g, '.')                               // spaces -> dots
    .replace(/\.{2,}/g, '.')                            // no ".." in a row
    .replace(/^[.-]+|[.-]+$/g, '');                     // no dot or hyphen at the start or end
  return name || 'employee';                            // e.g. a name written only in other alphabets
}

// Turns a team name into a Slack channel: "Data Science" -> "#data-science".
// Returns '' if nothing is left (the employee form rejects such team names).
function slackChannel(team) {
  const name = team.toLowerCase().trim()
    .replace(/\s+/g, '-')            // spaces -> hyphens
    .replace(/[^a-z0-9-]/g, '')      // drop everything else
    .replace(/-{2,}/g, '-')          // no "--" in a row
    .replace(/^-+|-+$/g, '');        // no hyphen at the start or end
  return name ? '#' + name : '';
}

// A name is taken if an Active account on this platform already uses it,
// or if another employee already has <name>@surge.test as their work email.
// Their own work email does not count: when IT retries Slack, they may already have Gmail with this name.
function isNameTaken(platform, name, employeeId) {
  const identifier = platform === 'Slack' ? '@' + name : name + '@surge.test';
  const account = db.prepare("SELECT 1 FROM mock_accounts WHERE platform = ? AND identifier = ? AND status = 'Active'").get(platform, identifier);
  const employee = db.prepare('SELECT 1 FROM employees WHERE work_email = ? AND id <> ?').get(name + '@surge.test', employeeId);
  return Boolean(account || employee);
}

// The first free name: sachini.rathnayake, then sachini.rathnayake2, sachini.rathnayake3, ...
function freeName(platform, employee) {
  const base = accountName(employee.full_name);
  let name = base;
  let number = 1;
  while (isNameTaken(platform, name, employee.id)) {
    number++;
    name = base + number;
  }
  return name;
}

function createGmail(employee) {
  if (isSwitchedToFail('Google Workspace')) {
    return { ok: false, message: 'Google Workspace account creation failed: simulated connection error' };
  }
  const address = freeName('Google Workspace', employee) + '@surge.test';
  db.prepare("INSERT INTO mock_accounts (platform, employee_id, identifier) VALUES ('Google Workspace', ?, ?)")
    .run(employee.id, address);
  return { ok: true, identifier: address };
}

function createSlack(employee) {
  if (isSwitchedToFail('Slack')) {
    return { ok: false, message: 'Slack account creation failed: simulated connection error' };
  }
  const handle = '@' + freeName('Slack', employee);
  const channels = '#general,' + slackChannel(employee.team);
  db.prepare("INSERT INTO mock_accounts (platform, employee_id, identifier, channels) VALUES ('Slack', ?, ?, ?)")
    .run(employee.id, handle, channels);
  return { ok: true, identifier: handle };
}

// Stops an account being used. reason is 'On Leave' or 'Restricted'.
function holdAccess(platform, employee, reason) {
  if (isSwitchedToFail(platform)) return { ok: false, message: `${platform} could not block access: simulated connection error` };
  db.prepare('INSERT OR IGNORE INTO access_holds (employee_id, platform, reason) VALUES (?, ?, ?)').run(employee.id, platform, reason);
  return { ok: true };
}

// Lets an account be used again. Only this reason is removed, so a Restricted account stays Restricted after leave.
function releaseAccess(platform, employee, reason) {
  if (isSwitchedToFail(platform)) return { ok: false, message: `${platform} could not give access back: simulated connection error` };
  db.prepare('DELETE FROM access_holds WHERE employee_id = ? AND platform = ? AND reason = ?').run(employee.id, platform, reason);
  return { ok: true };
}

// Removes an account for good, because the employee has left.
function removeAccess(platform, employee) {
  if (isSwitchedToFail(platform)) return { ok: false, message: `${platform} could not remove access: simulated connection error` };
  db.prepare("UPDATE mock_accounts SET status = 'Removed' WHERE employee_id = ? AND platform = ?").run(employee.id, platform);
  return { ok: true };
}

// TODO (Sprint 2): createGitHub, createPayroll, and the "change access" version.

module.exports = { createGmail, createSlack, holdAccess, releaseAccess, removeAccess, slackChannel };
