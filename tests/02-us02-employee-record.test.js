// US-02: Employee record (TC-09 to TC-17, TC-41 in "Sprint 1 - Test Cases.docx")
// Precondition: database has only the test users. All switches OFF unless stated.
// The tests run in order and build on each other, like the manual run.
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, setFail, loginAs, newHire, readPublic, actual } = require('./helpers');

let app, hr;
const ids = {};                                   // employee IDs created by earlier tests
before(async () => { app = await startApp('empty'); hr = await loginAs(app.base, 'hr'); });
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

const countEmployees = () => app.db.prepare('SELECT COUNT(*) AS n FROM employees').get().n;
const getEmployee = async id => (await hr.get('/api/employees/' + id)).data.employee;

describe('US-02: Employee record', () => {
  test('TC-09 (AC 2.1, 2.5) Add a valid employee: listed with ID, position, team and status', async t => {
    const r = await hr.post('/api/employees', newHire());          // Tharindu Silva from the test data
    assert.equal(r.status, 201);
    ids.tharindu = r.data.id;
    const row = (await hr.get('/api/employees')).data.find(e => e.id === ids.tharindu);
    assert.equal(row.full_name, 'Tharindu Silva');
    for (const key of ['id', 'position', 'team', 'status']) assert.ok(row[key], key);
    actual(t, `saved as ID ${row.id}: ${row.full_name}, ${row.position}, ${row.team}, ${row.status}`);
  });

  test('TC-10 (AC 2.3) Initial status is Pending (Google fail ON)', async t => {
    setFail(app.db, 'Google Workspace', true);
    const r = await hr.post('/api/employees', newHire({ full_name: 'Sanduni Perera', position: 'HR Executive', team: 'HR', manager_id: 2 }));
    assert.equal(r.status, 201);
    ids.sanduni = r.data.id;
    const emp = await getEmployee(ids.sanduni);
    assert.equal(emp.status, 'Pending');
    assert.equal(emp.manager, 'Nadeesha Perera');
    actual(t, `Sanduni Perera saved as ID ${emp.id}, status ${emp.status}, manager ${emp.manager}`);
  });

  test('TC-11 (AC 2.3) IDs are unique', async t => {
    setFail(app.db, 'Slack', true);                              // these two stay Pending (used by TC-41)
    const a = await hr.post('/api/employees', newHire({ full_name: 'Kavindu Jayawardena', date_of_joining: '2026-12-14' }));
    const b = await hr.post('/api/employees', newHire({ full_name: 'Amaya Fernando', date_of_joining: '2026-12-14' }));
    assert.notEqual(a.data.id, b.data.id);
    const all = (await hr.get('/api/employees')).data.map(e => e.id);
    assert.equal(new Set(all).size, all.length, 'no ID repeated in the list');
    actual(t, `the two new employees got IDs ${a.data.id} and ${b.data.id}; no ID repeated in the list of ${all.length}`);
  });

  test('TC-12 (AC 2.1, 2.2) Required fields: message next to the empty field, nothing saved', async t => {
    const before = countEmployees();
    for (const field of ['full_name', 'position', 'team', 'manager_id', 'date_of_joining']) {
      const r = await hr.post('/api/employees', newHire({ full_name: 'Not Saved', [field]: '' }));
      assert.equal(r.status, 400, field);
      assert.deepEqual(r.data.errors, { [field]: 'Required' });
    }
    assert.equal(countEmployees(), before, 'list unchanged');
    actual(t, 'each of the 5 fields left empty gave "Required" for that field only; nothing saved');
  });

  test('TC-13 (AC 2.4) Edit an employee: position changed to Senior Software Engineer', async t => {
    const emp = await getEmployee(ids.tharindu);
    const r = await hr.put('/api/employees/' + ids.tharindu, { position: 'Senior Software Engineer', team: emp.team, manager_id: emp.manager_id, date_of_joining: emp.date_of_joining });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.changed, ['position']);
    assert.equal((await getEmployee(ids.tharindu)).position, 'Senior Software Engineer', 'employee page');
    const row = (await hr.get('/api/employees?search=Tharindu')).data.find(e => e.id === ids.tharindu);
    assert.equal(row.position, 'Senior Software Engineer', 'list');
    actual(t, `saved; changed: ${r.data.changed}; page and list show "${row.position}"`);
  });

  test('TC-14 (AC 2.2) Edit with a blank field: message shown, old manager kept', async t => {
    const emp = await getEmployee(ids.tharindu);
    const r = await hr.put('/api/employees/' + ids.tharindu, { position: emp.position, team: emp.team, manager_id: '', date_of_joining: emp.date_of_joining });
    assert.equal(r.status, 400);
    assert.equal(r.data.errors.manager_id, 'Required');
    const after = await getEmployee(ids.tharindu);
    assert.equal(after.manager, 'Chamara Wickramasinghe');
    actual(t, `"${r.data.errors.manager_id}" under Manager; manager is still ${after.manager}`);
  });

  test('TC-15 (AC 2.6) Search by name: only matching employees', async t => {
    assert.ok(countEmployees() >= 3, 'at least three employees');
    const list = (await hr.get('/api/employees?search=Tharindu')).data;
    assert.ok(list.length >= 1);
    for (const e of list) assert.match(e.full_name, /Tharindu/i);
    actual(t, `"Tharindu" showed ${list.length}: ${list.map(e => `${e.id} ${e.full_name}`).join(', ')}`);
  });

  test('TC-16 (AC 2.6) Filter by status: only Pending, then only Active', async t => {
    const pending = (await hr.get('/api/employees?status=Pending')).data;
    const active = (await hr.get('/api/employees?status=Active')).data;
    assert.ok(pending.length >= 1 && active.length >= 1);
    for (const e of pending) assert.equal(e.status, 'Pending');
    for (const e of active) assert.equal(e.status, 'Active');
    actual(t, `Pending: IDs ${pending.map(e => e.id).join(', ')}; Active: IDs ${active.map(e => e.id).join(', ')}`);
  });

  test('TC-17 (AC 2.6) No match: "No employees found"', async t => {
    const list = (await hr.get('/api/employees?search=Zzzz')).data;
    assert.deepEqual(list, []);
    assert.match(readPublic('employees.html'), /'No employees found'/);
    actual(t, 'no employees returned; the list shows "No employees found"');
  });

  test('TC-41 (AC 2.6) Search and filter together', async t => {
    const list = (await hr.get('/api/employees?status=Pending&search=Kav')).data;
    assert.deepEqual(list.map(e => e.full_name), ['Kavindu Jayawardena']);
    actual(t, `Pending + "Kav" showed only ${list.map(e => `${e.full_name} (${e.status})`)}`);
  });
});
