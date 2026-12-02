// Fills the database with dummy data. Run with:  npm run seed
// WARNING: this wipes existing data first, so you always start from the same state.
const bcrypt = require('bcryptjs');
const db = require('./db');

const EMPTY = process.argv.includes('--empty');   // npm run seed:empty -> only the 5 test logins, no employees
const PASSWORD = 'Test@1234';
const hash = bcrypt.hashSync(PASSWORD, 10);

db.exec(`
  DELETE FROM platform_results; DELETE FROM events; DELETE FROM mock_accounts;
  DELETE FROM users; DELETE FROM employees;
  DELETE FROM sqlite_sequence;
  UPDATE mock_settings SET fail_on = 0;
`);

const addEmp = db.prepare(`INSERT INTO employees
  (full_name, position, team, manager_id, date_of_joining, status, work_email)
  VALUES (@full_name,@position,@team,@manager_id,@date_of_joining,@status,@work_email)`);

// Managers first so other employees can point at them
const emps = [
  { full_name:'Chamara Wickramasinghe', position:'Engineering Manager', team:'Engineering', manager_id:null, date_of_joining:'2021-03-01', status:'Active',  work_email:'chamara.wickramasinghe@surge.test' },
  { full_name:'Nadeesha Perera',        position:'HR Executive',        team:'HR',          manager_id:null, date_of_joining:'2022-06-15', status:'Active',  work_email:'nadeesha.perera@surge.test' },
  { full_name:'Kasun Fernando',         position:'IT Administrator',    team:'IT',          manager_id:null, date_of_joining:'2022-01-10', status:'Active',  work_email:'kasun.fernando@surge.test' },
  { full_name:'Dilini Jayasinghe',      position:'Security and Audit Officer', team:'Security', manager_id:null, date_of_joining:'2020-09-01', status:'Active', work_email:'dilini.jayasinghe@surge.test' },
  { full_name:'Sachini Rathnayake',     position:'Software Engineer',   team:'Engineering', manager_id:1,    date_of_joining:'2024-05-20', status:'Active',  work_email:'sachini.rathnayake@surge.test' },
  // Pending because his Slack account failed (see event seed-003). His Gmail account was created, so he has a work email.
  { full_name:'Tharindu Silva',         position:'Software Engineer',   team:'Engineering', manager_id:1,    date_of_joining:'2026-12-07', status:'Pending', work_email:'tharindu.silva@surge.test' },
  { full_name:'Sanduni Perera',         position:'HR Executive',        team:'HR',          manager_id:2,    date_of_joining:'2023-02-13', status:'On Leave',work_email:'sanduni.perera@surge.test' },
  { full_name:'Ruwan Gunasekara',       position:'QA Engineer',         team:'Engineering', manager_id:1,    date_of_joining:'2022-11-01', status:'Exited',  work_email:null },
];
if (!EMPTY) emps.forEach(e => addEmp.run(e));

// One login per role (password for all: Test@1234)
const addUser = db.prepare('INSERT INTO users (email,password_hash,role,employee_id) VALUES (?,?,?,?)');
const L = id => (EMPTY ? null : id);
addUser.run('hr@surge.test',       hash, 'hr',       L(2));
addUser.run('it@surge.test',       hash, 'it',       L(3));
addUser.run('security@surge.test', hash, 'security', L(4));
addUser.run('manager@surge.test',  hash, 'manager',  L(1));
addUser.run('employee@surge.test', hash, 'employee', L(5));

if (EMPTY) { console.log('Empty seed complete: only the 5 test logins (password Test@1234).'); process.exit(0); }

// Dummy events and platform results so the event log and dashboard have something to show
const addEvent = db.prepare(`INSERT INTO events (event_uid,type,employee_id,payload,created_by,created_at,overall_status)
  VALUES (?,?,?,?,?,?,?)`);
const addResult = db.prepare(`INSERT INTO platform_results (event_id,platform,status,message,processed_at)
  VALUES (?,?,?,?,?)`);
const addAcct = db.prepare(`INSERT INTO mock_accounts (platform,employee_id,identifier,channels,status)
  VALUES (?,?,?,?,?)`);

function seedEvent(uid,type,empId,when,results){
  const overall = results.some(r=>r[1]==='Failed') ? 'Failed' : results.some(r=>r[1]==='Pending') ? 'Pending' : 'Success';
  const id = addEvent.run(uid,type,empId,'{}',1,when,overall).lastInsertRowid;
  results.forEach(([platform,status,msg]) => addResult.run(id,platform,status,msg||null,when));
}

// Successful hires for existing employees
seedEvent('seed-001','Hired',5,'2024-05-20 09:00:00',[['Google Workspace','Success'],['Slack','Success']]);
seedEvent('seed-002','Hired',7,'2023-02-13 09:00:00',[['Google Workspace','Success'],['Slack','Success']]);
// A failed hire: Tharindu's Slack account failed, so he is still Pending
seedEvent('seed-003','Hired',6,'2026-11-30 10:15:00',[['Google Workspace','Success'],['Slack','Failed','Slack account creation failed: simulated connection error']]);

// Matching mock accounts: every seeded employee who has a work email also has a Gmail and a Slack account
[
  [1,'chamara.wickramasinghe','#general,#engineering'],
  [2,'nadeesha.perera','#general,#hr'],
  [3,'kasun.fernando','#general,#it'],
  [4,'dilini.jayasinghe','#general,#security'],
  [5,'sachini.rathnayake','#general,#engineering'],
  [7,'sanduni.perera','#general,#hr'],
].forEach(([id,h,ch]) => {
  addAcct.run('Google Workspace',id,h+'@surge.test',null,'Active');
  addAcct.run('Slack',id,'@'+h,ch,'Active');
});
addAcct.run('Google Workspace',6,'tharindu.silva@surge.test',null,'Active');

console.log('Seed complete. Logins (password Test@1234): hr@, it@, security@, manager@, employee@surge.test');
