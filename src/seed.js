// Fills the database with dummy data. Run with:  npm run seed
// WARNING: this wipes existing data first, so you always start from the same state.
//
// npm run seed:empty -> only the 5 test logins and the 5 staff behind them (with their Gmail and Slack accounts),
// no events and no new hires. Used before the manual test cases, so there are managers to choose from.
const bcrypt = require('bcryptjs');
const db = require('./db');

const EMPTY = process.argv.includes('--empty');
const PASSWORD = 'Test@1234';
const passwordHash = bcrypt.hashSync(PASSWORD, 10);

// 1. Start from an empty database
db.exec(`
  DELETE FROM retries;
  DELETE FROM platform_results;
  DELETE FROM events;
  DELETE FROM mock_accounts;
  DELETE FROM access_holds;
  DELETE FROM users;
  DELETE FROM employees;
  DELETE FROM sqlite_sequence;
  UPDATE mock_settings SET fail_on = 0;
`);

// 2. Employees. The order matters: they get IDs 1, 2, 3, ... in this order.
//    The first 5 are the people behind the 5 logins.
const staff = [
  ['Chamara Wickramasinghe', 'Engineering Manager',        'Engineering', null, '2021-03-01', 'Active', 'chamara.wickramasinghe@surge.test'],
  ['Nadeesha Perera',        'HR Executive',               'HR',          null, '2022-06-15', 'Active', 'nadeesha.perera@surge.test'],
  ['Kasun Fernando',         'IT Administrator',           'IT',          null, '2022-01-10', 'Active', 'kasun.fernando@surge.test'],
  ['Dilini Jayasinghe',      'Security and Audit Officer', 'Security',    null, '2020-09-01', 'Active', 'dilini.jayasinghe@surge.test'],
  ['Sachini Rathnayake',     'Software Engineer',          'Engineering', 1,    '2024-05-20', 'Active', 'sachini.rathnayake@surge.test'],
];
const extraEmployees = [
  // Pending because his Slack account failed (see event seed-003). His Gmail account was created, so he has a work email.
  ['Tharindu Silva',         'Software Engineer',          'Engineering', 1,    '2026-12-07', 'Pending',  'tharindu.silva@surge.test'],
  ['Sanduni Perera',         'HR Executive',               'HR',          2,    '2023-02-13', 'On Leave', 'sanduni.perera@surge.test'],
  ['Ruwan Gunasekara',       'QA Engineer',                'Engineering', 1,    '2022-11-01', 'Exited',   null],
];

const addEmployee = db.prepare(`INSERT INTO employees
  (full_name, position, team, manager_id, date_of_joining, status, work_email) VALUES (?, ?, ?, ?, ?, ?, ?)`);
for (const person of staff) addEmployee.run(...person);
if (!EMPTY) {
  for (const person of extraEmployees) addEmployee.run(...person);
}

// 3. One login per role (password for all: Test@1234)
const addUser = db.prepare('INSERT INTO users (email, password_hash, role, employee_id) VALUES (?, ?, ?, ?)');
addUser.run('hr@surge.test',       passwordHash, 'hr',       2);
addUser.run('it@surge.test',       passwordHash, 'it',       3);
addUser.run('security@surge.test', passwordHash, 'security', 4);
addUser.run('manager@surge.test',  passwordHash, 'manager',  1);
addUser.run('employee@surge.test', passwordHash, 'employee', 5);

// 4. Gmail and Slack accounts for everyone who has a work email
const addAccount = db.prepare('INSERT INTO mock_accounts (platform, employee_id, identifier, channels) VALUES (?, ?, ?, ?)');
function addGmailAndSlack(employeeId, name, channels) {
  addAccount.run('Google Workspace', employeeId, name + '@surge.test', null);
  addAccount.run('Slack', employeeId, '@' + name, channels);
}
addGmailAndSlack(1, 'chamara.wickramasinghe', '#general,#engineering');
addGmailAndSlack(2, 'nadeesha.perera',        '#general,#hr');
addGmailAndSlack(3, 'kasun.fernando',         '#general,#it');
addGmailAndSlack(4, 'dilini.jayasinghe',      '#general,#security');
addGmailAndSlack(5, 'sachini.rathnayake',     '#general,#engineering');

if (EMPTY) {
  console.log('Empty seed complete: the 5 test logins and their 5 staff, no events (password Test@1234).');
  process.exit(0);
}

addGmailAndSlack(7, 'sanduni.perera', '#general,#hr');
addAccount.run('Google Workspace', 6, 'tharindu.silva@surge.test', null);   // Tharindu has Gmail but no Slack

// Sanduni is on leave, so her accounts are paused
const addHold = db.prepare("INSERT INTO access_holds (employee_id, platform, reason) VALUES (?, ?, 'On Leave')");
addHold.run(7, 'Google Workspace');
addHold.run(7, 'Slack');

// 5. A few events, so the Event Log and Dashboard have something to show.
//    created_by is 1 and payload is '{}' for all of them.
const addEvent = db.prepare(`INSERT INTO events (event_uid, type, employee_id, payload, created_by, created_at, overall_status)
  VALUES (?, ?, ?, '{}', 1, ?, ?)`);
const addResult = db.prepare(`INSERT INTO platform_results (event_id, platform, status, message, processed_at)
  VALUES (?, ?, ?, ?, ?)`);

// Successful hires
let eventId = addEvent.run('seed-001', 'Hired', 5, '2024-05-20 09:00:00', 'Success').lastInsertRowid;
addResult.run(eventId, 'Google Workspace', 'Success', null, '2024-05-20 09:00:00');
addResult.run(eventId, 'Slack',            'Success', null, '2024-05-20 09:00:00');

eventId = addEvent.run('seed-002', 'Hired', 7, '2023-02-13 09:00:00', 'Success').lastInsertRowid;
addResult.run(eventId, 'Google Workspace', 'Success', null, '2023-02-13 09:00:00');
addResult.run(eventId, 'Slack',            'Success', null, '2023-02-13 09:00:00');

// A failed hire: Tharindu's Slack account failed, so he is still Pending
eventId = addEvent.run('seed-003', 'Hired', 6, '2026-11-30 10:15:00', 'Failed').lastInsertRowid;
addResult.run(eventId, 'Google Workspace', 'Success', null, '2026-11-30 10:15:00');
addResult.run(eventId, 'Slack',            'Failed', 'Slack account creation failed: simulated connection error', '2026-11-30 10:15:00');

console.log('Seed complete. Logins (password Test@1234): hr@, it@, security@, manager@, employee@surge.test');
