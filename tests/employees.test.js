// US-02: Employee record (add, edit, search, filter)
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, setFail, loginAs, newHire } = require('./helpers');

let app, hr;
before(async () => { app = await startApp('empty'); hr = await loginAs(app.base, 'hr'); });
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

const countEmployees = () => app.db.prepare('SELECT COUNT(*) AS n FROM employees').get().n;

test('each of the five fields is required, and nothing is saved (TC-12)', async () => {
  const before = countEmployees();
  for (const field of ['full_name', 'position', 'team', 'manager_id', 'date_of_joining']) {
    const r = await hr.post('/api/employees', newHire({ [field]: '' }));
    assert.equal(r.status, 400, field);
    assert.deepEqual(r.data.errors, { [field]: 'Required' }, `only ${field} is reported`);
  }
  const blanks = await hr.post('/api/employees', newHire({ team: '   ' }));
  assert.equal(blanks.data.errors.team, 'Required', 'spaces only count as empty');
  assert.equal(countEmployees(), before, 'no employee saved');
});

test('invalid values are refused (AC 2.2)', async () => {
  const r = await hr.post('/api/employees', newHire({ date_of_joining: '2026-02-30', manager_id: 999 }));
  assert.equal(r.status, 400);
  assert.equal(r.data.errors.date_of_joining, 'Must be a real date in YYYY-MM-DD format');
  assert.equal(r.data.errors.manager_id, 'This manager does not exist');
});

test('a new employee gets a unique ID and starts as Pending (TC-10, TC-11)', async () => {
  setFail(app.db, 'Google Workspace', true);     // so the accounts are not created and the status stays Pending
  const a = await hr.post('/api/employees', newHire({ full_name: 'Sanduni Perera', position: 'HR Executive', team: 'HR', manager_id: 2 }));
  const b = await hr.post('/api/employees', newHire({ full_name: 'Kavindu Jayawardena' }));
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.notEqual(a.data.id, b.data.id, 'IDs are unique');
  const emp = (await hr.get('/api/employees/' + a.data.id)).data.employee;
  assert.equal(emp.status, 'Pending');
});

test('the same person cannot be added twice (409)', async () => {
  await hr.post('/api/employees', newHire({ full_name: 'Amaya Fernando' }));
  const again = await hr.post('/api/employees', newHire({ full_name: 'amaya fernando', team: 'engineering' }));
  assert.equal(again.status, 409);
  assert.match(again.data.error, /already in the system/);
});

test('the employee list shows ID, name, position, team and status (TC-09, AC 2.5)', async () => {
  const list = (await hr.get('/api/employees')).data;
  assert.ok(list.length >= 5);
  for (const key of ['id', 'full_name', 'position', 'team', 'status']) assert.ok(key in list[0], key);
});

test('HR can edit position, team, manager and date of joining (TC-13)', async () => {
  const { id } = (await hr.post('/api/employees', newHire({ full_name: 'Nimali Dissanayake' }))).data;
  const r = await hr.put('/api/employees/' + id, { position: 'Senior Software Engineer', team: 'Data Science', manager_id: 2, date_of_joining: '2027-01-04' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.changed.sort(), ['date_of_joining', 'manager_id', 'position', 'team']);
  const emp = (await hr.get('/api/employees/' + id)).data.employee;
  assert.equal(emp.position, 'Senior Software Engineer');
  assert.equal(emp.team, 'Data Science');
  assert.equal(emp.manager, 'Nadeesha Perera');
  assert.equal(emp.date_of_joining, '2027-01-04');
  const inList = (await hr.get('/api/employees?search=Nimali')).data[0];
  assert.equal(inList.position, 'Senior Software Engineer', 'the list shows the new position');
});

test('editing with a blank field is refused and the old value is kept (TC-14)', async () => {
  const { id } = (await hr.post('/api/employees', newHire({ full_name: 'Ruwan Gunasekara' }))).data;
  const r = await hr.put('/api/employees/' + id, { position: 'Software Engineer', team: 'Engineering', manager_id: '', date_of_joining: '2026-12-07' });
  assert.equal(r.status, 400);
  assert.equal(r.data.errors.manager_id, 'Required');
  assert.equal((await hr.get('/api/employees/' + id)).data.employee.manager_id, 1, 'old manager kept');
});

test('an employee cannot be their own manager or managed by someone who reports to them', async () => {
  const boss = (await hr.post('/api/employees', newHire({ full_name: 'Boss Person' }))).data.id;
  const report = (await hr.post('/api/employees', newHire({ full_name: 'Report Person', manager_id: boss }))).data.id;
  const self = await hr.put('/api/employees/' + boss, { position: 'Software Engineer', team: 'Engineering', manager_id: boss, date_of_joining: '2026-12-07' });
  assert.equal(self.data.errors.manager_id, 'An employee cannot be their own manager');
  const loop = await hr.put('/api/employees/' + boss, { position: 'Software Engineer', team: 'Engineering', manager_id: report, date_of_joining: '2026-12-07' });
  assert.match(loop.data.errors.manager_id, /reports to this employee/);
});

test('search by name returns only matching employees (TC-15)', async () => {
  await hr.post('/api/employees', newHire());               // Tharindu Silva
  const list = (await hr.get('/api/employees?search=Tharindu')).data;
  assert.ok(list.length >= 1);
  for (const e of list) assert.match(e.full_name, /Tharindu/i);
});

test('filter by status returns only that status (TC-16)', async () => {
  for (const status of ['Pending', 'Active']) {
    const list = (await hr.get('/api/employees?status=' + status)).data;
    assert.ok(list.length >= 1, `at least one ${status}`);
    for (const e of list) assert.equal(e.status, status);
  }
});

test('search and filter work together (TC-41)', async () => {
  const list = (await hr.get('/api/employees?status=Pending&search=Kav')).data;
  assert.deepEqual(list.map(e => e.full_name), ['Kavindu Jayawardena']);
});

test('no match returns an empty list, shown as "No employees found" (TC-17)', async () => {
  const list = (await hr.get('/api/employees?search=Zzzz')).data;
  assert.deepEqual(list, []);
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'employees.html'), 'utf8');
  assert.match(page, /'No employees found'/);
});
