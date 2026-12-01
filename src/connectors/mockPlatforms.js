// Mock versions of the real platforms. Each function returns { ok, identifier?, message? }.
// A platform fails on purpose when its switch (mock_settings.fail_on) is 1.
const db = require('../db');

function isFailing(platform) {
  return db.prepare('SELECT fail_on FROM mock_settings WHERE platform = ?').get(platform)?.fail_on === 1;
}
const fail = (platform, what) => ({ ok: false, message: `${platform} ${what} failed: simulated connection error` });

// --- Google Workspace (Gmail) ---
function createGmail(employee) {
  if (isFailing('Google Workspace')) return fail('Google Workspace', 'account creation');
  const base = employee.full_name.toLowerCase().trim().replace(/\s+/g, '.');
  let address = `${base}@surge.test`, n = 1;
  const taken = db.prepare("SELECT 1 FROM mock_accounts WHERE platform='Google Workspace' AND identifier=? AND status='Active'");
  while (taken.get(address)) { n++; address = `${base}${n}@surge.test`; }   // tharindu.silva2@surge.test
  db.prepare("INSERT INTO mock_accounts (platform, employee_id, identifier) VALUES ('Google Workspace', ?, ?)").run(employee.id, address);
  return { ok: true, identifier: address };
}

// --- Slack ---
function createSlack(employee) {
  if (isFailing('Slack')) return fail('Slack', 'account creation');
  const handle = '@' + employee.full_name.toLowerCase().trim().replace(/\s+/g, '.');
  const channels = `#general,#${employee.team.toLowerCase()}`;
  db.prepare("INSERT INTO mock_accounts (platform, employee_id, identifier, channels) VALUES ('Slack', ?, ?, ?)").run(employee.id, handle, channels);
  return { ok: true, identifier: handle };
}

// TODO (Sprint 2): createGitHub, createPayroll, and the "remove account" / "change access" versions.

module.exports = { 'Google Workspace': { create: createGmail }, 'Slack': { create: createSlack } };
