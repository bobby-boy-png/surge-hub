// Mock versions of the real platforms. Each function returns { ok, identifier?, message? }.
// A platform fails on purpose when its switch (mock_settings.fail_on) is 1.
const db = require('../db');

function isFailing(platform) {
  return db.prepare('SELECT fail_on FROM mock_settings WHERE platform = ?').get(platform)?.fail_on === 1;
}
const fail = (platform, what) => ({ ok: false, message: `${platform} ${what} failed: simulated connection error` });

// Turns a full name into a safe account name: "Sachini Rathnayake" -> "sachini.rathnayake".
// Accents are removed (é -> e) and anything that is not a letter, digit, space, dot or hyphen is dropped.
function accountBase(fullName) {
  const base = fullName
    .normalize('NFD').replace(/[̀-ͯ]/g, '')   // remove accents
    .toLowerCase()
    .replace(/[^a-z0-9 .-]/g, '')                       // drop special characters
    .trim()
    .replace(/\s+/g, '.')                               // spaces -> dots
    .replace(/\.{2,}/g, '.')                            // no ".." in a row
    .replace(/^[.-]+|[.-]+$/g, '');                     // no dot or hyphen at the start or end
  return base || 'employee';                            // e.g. a name written only in other alphabets
}

// Turns a team name into a safe Slack channel: "Data Science" -> "#data-science".
// Lowercase, spaces become hyphens, every other special character is removed.
// Returns '' if nothing is left (the employee form rejects such team names).
function slackChannel(team) {
  const name = team.toLowerCase().trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  return name ? '#' + name : '';
}

// Is this account name already used? A name counts as taken if:
//  - an Active mock account on this platform already has it, or
//  - any employee already has <name>@surge.test as their work email.
function isNameTaken(platform, name) {
  const identifier = platform === 'Slack' ? '@' + name : name + '@surge.test';
  const inAccounts = db.prepare(
    "SELECT 1 FROM mock_accounts WHERE platform = ? AND identifier = ? AND status = 'Active'").get(platform, identifier);
  const inEmployees = db.prepare('SELECT 1 FROM employees WHERE work_email = ?').get(name + '@surge.test');
  return Boolean(inAccounts || inEmployees);
}

// Finds the first free name: sachini.rathnayake, then sachini.rathnayake2, sachini.rathnayake3, ...
function freeName(platform, fullName) {
  const base = accountBase(fullName);
  let name = base, n = 1;
  while (isNameTaken(platform, name)) { n++; name = base + n; }
  return name;
}

// --- Google Workspace (Gmail) ---
function createGmail(employee) {
  if (isFailing('Google Workspace')) return fail('Google Workspace', 'account creation');
  const address = freeName('Google Workspace', employee.full_name) + '@surge.test';
  db.prepare("INSERT INTO mock_accounts (platform, employee_id, identifier) VALUES ('Google Workspace', ?, ?)").run(employee.id, address);
  return { ok: true, identifier: address };
}

// --- Slack ---
function createSlack(employee) {
  if (isFailing('Slack')) return fail('Slack', 'account creation');
  const handle = '@' + freeName('Slack', employee.full_name);
  const channels = `#general,${slackChannel(employee.team)}`;
  db.prepare("INSERT INTO mock_accounts (platform, employee_id, identifier, channels) VALUES ('Slack', ?, ?, ?)").run(employee.id, handle, channels);
  return { ok: true, identifier: handle };
}

// TODO (Sprint 2): createGitHub, createPayroll, and the "remove account" / "change access" versions.

module.exports = {
  'Google Workspace': { create: createGmail },
  'Slack': { create: createSlack },
  slackChannel,          // used by the employee form validation
};
