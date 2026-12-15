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
  // Pending because his Slack account failed (see his Hired event below). His Gmail account was created, so he has a work email.
  ['Tharindu Silva',         'Software Engineer',          'Engineering', 1,    '2026-12-07', 'Pending',  'tharindu.silva@surge.test'],
  ['Sanduni Perera',         'HR Executive',               'HR',          2,    '2023-02-13', 'On Leave', 'sanduni.perera@surge.test'],
  ['Ruwan Gunasekara',       'QA Engineer',                'Engineering', 1,    '2022-11-01', 'Exited',   null],

  // More people, so every department has a team. Managers: 1 = Engineering, 2 = HR, 3 = IT, 4 = Security.
  ['Dinuka Rajapaksha',      'Senior Software Engineer',   'Engineering', 1,    '2021-08-16', 'Active',   'dinuka.rajapaksha@surge.test'],
  ['Ishara Bandara',         'Software Engineer',          'Engineering', 1,    '2023-04-03', 'Active',   'ishara.bandara@surge.test'],
  ['Malith Gunawardena',     'QA Engineer',                'Engineering', 1,    '2023-09-11', 'Active',   'malith.gunawardena@surge.test'],
  ['Hiruni Weerasinghe',     'Software Engineer',          'Engineering', 1,    '2024-01-15', 'On Leave', 'hiruni.weerasinghe@surge.test'],
  ['Kavindu Herath',         'Software Engineer',          'Engineering', 1,    '2025-06-02', 'Active',   'kavindu.herath@surge.test'],
  ['Thilini Abeysekara',     'HR Executive',               'HR',          2,    '2022-10-03', 'Active',   'thilini.abeysekara@surge.test'],
  ['Roshan Mendis',          'HR Assistant',               'HR',          2,    '2024-03-18', 'Active',   'roshan.mendis@surge.test'],
  ['Nimali Karunaratne',     'HR Assistant',               'HR',          2,    '2025-02-10', 'Active',   'nimali.karunaratne@surge.test'],
  ['Gayan Liyanage',         'HR Executive',               'HR',          2,    '2025-08-04', 'Active',   'gayan.liyanage@surge.test'],
  ['Pasindu Jayawardena',    'IT Administrator',           'IT',          3,    '2022-05-09', 'Active',   'pasindu.jayawardena@surge.test'],
  ['Dulani Samaraweera',     'IT Support Technician',      'IT',          3,    '2023-07-24', 'Active',   'dulani.samaraweera@surge.test'],
  ['Shehan Cooray',          'IT Support Technician',      'IT',          3,    '2024-09-02', 'On Leave', 'shehan.cooray@surge.test'],
  ['Lahiru Senanayake',      'IT Support Technician',      'IT',          3,    '2025-03-17', 'Active',   'lahiru.senanayake@surge.test'],
  ['Amaya Dissanayake',      'IT Administrator',           'IT',          3,    '2025-10-06', 'Active',   'amaya.dissanayake@surge.test'],
  ['Yasiru Ekanayake',       'Security Analyst',           'Security',    4,    '2021-11-22', 'Active',   'yasiru.ekanayake@surge.test'],
  ['Nethmi Ranasinghe',      'Security Analyst',           'Security',    4,    '2023-05-08', 'Active',   'nethmi.ranasinghe@surge.test'],
  ['Buddhika Wijesinghe',    'Security Analyst',           'Security',    4,    '2024-07-01', 'Active',   'buddhika.wijesinghe@surge.test'],
  ['Chathuri Amarasekara',   'Security and Audit Officer', 'Security',    4,    '2022-02-14', 'Exited',   'chathuri.amarasekara@surge.test'],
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

// The extra people (employee 9 and up) all have both accounts, e.g. "@ishara.bandara" in #general and #engineering
const extraPeople = db.prepare('SELECT * FROM employees WHERE id >= 9').all();
for (const person of extraPeople) {
  addGmailAndSlack(person.id, person.work_email.replace('@surge.test', ''), '#general,#' + person.team.toLowerCase());
  if (person.status === 'On Leave') {
    addHold.run(person.id, 'Google Workspace');
    addHold.run(person.id, 'Slack');
  }
}
const idOf = name => db.prepare('SELECT id FROM employees WHERE full_name = ?').get(name).id;

// Chathuri has left, so her accounts are removed
db.prepare("UPDATE mock_accounts SET status = 'Removed' WHERE employee_id = ?").run(idOf('Chathuri Amarasekara'));

// 5. Events, so the Event Log, Dashboard, Audit Trail and Leavers pages have something to show.
//    Each one is { type, employee, time }. By default both platforms succeeded.
const SLACK_ERROR = 'Slack account creation failed: simulated connection error';
const inDays = days => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const events = [
  { type: 'Hired', employee: 5, time: '2024-05-20 09:00:00' },
  { type: 'Hired', employee: 7, time: '2023-02-13 09:00:00' },
  // A failed hire: Tharindu's Slack account failed, so he is still Pending. IT can retry it.
  { type: 'Hired', employee: 6, time: '2026-11-30 10:15:00', slackError: SLACK_ERROR },
  // Everyone else was hired on their date of joining
  ...extraPeople.map(person => ({ type: 'Hired', employee: person.id, time: person.date_of_joining + ' 03:30:00' })),
  { type: 'Leave started', employee: idOf('Hiruni Weerasinghe'), time: '2026-11-16 04:10:00' },
  { type: 'Leave started', employee: idOf('Shehan Cooray'),      time: '2026-12-01 05:25:00' },
  // Chathuri has left. Lahiru is leaving in 30 days, so nothing has been removed yet (the event is Pending).
  { type: 'Exited', employee: idOf('Chathuri Amarasekara'), time: '2026-10-30 04:00:00', lastDay: '2026-10-30' },
  { type: 'Exited', employee: idOf('Lahiru Senanayake'),    time: '2026-12-10 06:40:00', lastDay: inDays(30), pending: true },
];
events.sort((a, b) => a.time.localeCompare(b.time));   // oldest first, so the newest event gets the highest ID

// created_by is 1 (the HR login) for all of them
const addEvent = db.prepare(`INSERT INTO events (event_uid, type, employee_id, payload, created_by, created_at, overall_status)
  VALUES (?, ?, ?, ?, 1, ?, ?)`);
const addResult = db.prepare(`INSERT INTO platform_results (event_id, platform, status, message, processed_at)
  VALUES (?, ?, ?, ?, ?)`);

events.forEach((event, index) => {
  const status = event.pending ? 'Pending' : event.slackError ? 'Failed' : 'Success';
  const payload = JSON.stringify(event.lastDay ? { last_working_day: event.lastDay } : {});
  const uid = 'seed-' + String(index + 1).padStart(3, '0');   // seed-001, seed-002, ...
  const eventId = addEvent.run(uid, event.type, event.employee, payload, event.time, status).lastInsertRowid;
  if (event.pending) return;   // no platform has processed it yet
  addResult.run(eventId, 'Google Workspace', 'Success', null, event.time);
  addResult.run(eventId, 'Slack', event.slackError ? 'Failed' : 'Success', event.slackError || null, event.time);
});

console.log('Seed complete. Logins (password Test@1234): hr@, it@, security@, manager@, employee@surge.test');
