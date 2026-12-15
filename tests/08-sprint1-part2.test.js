// The rest of Sprint 1: PB-15, PB-16, PB-17, PB-19, PB-20, PB-21 and PB-22 in the product backlog.
// Each test uses its own new employees, so the order does not matter.
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, setFail, loginAs, newHire } = require('./helpers');

let app, hr, it, security, manager, employee;
before(async () => {
  app = await startApp('empty');
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
  security = await loginAs(app.base, 'security');
  manager = await loginAs(app.base, 'manager');
  employee = await loginAs(app.base, 'employee');
});
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

const hire = async (full_name, changes = {}) => (await hr.post('/api/employees', newHire({ full_name, ...changes }))).data.id;
const leave = (id, action) => hr.post(`/api/employees/${id}/leave`, { action });
const restrict = (id, platform, restricted) => it.post('/api/access/' + id, { platform, restricted });
const statusOf = async id => (await hr.get('/api/employees/' + id)).data.employee.status;
// e.g. { 'Google Workspace': 'Active', Slack: 'Paused' }
const accessOf = async id => Object.fromEntries((await hr.get('/api/mock/accounts')).data
  .filter(a => a.employee_id === id).map(a => [a.platform, a.status]));
const audit = async filters => (await security.get('/api/audit?' + new URLSearchParams(filters))).data.rows;

describe('PB-15: Leave start and leave end', () => {
  test('Leave start: On Leave, accounts paused, event saved', async () => {
    const id = await hire('Leave Start');
    assert.equal((await leave(id, 'start')).status, 200);
    assert.equal(await statusOf(id), 'On Leave');
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Paused', Slack: 'Paused' });
    const { latestEvent, results } = (await hr.get('/api/employees/' + id)).data;
    assert.equal(latestEvent.type, 'Leave started');
    assert.deepEqual(results.map(r => r.status), ['Success', 'Success']);
  });

  test('Leave end: Active again, accounts work again, event saved', async () => {
    const id = await hire('Leave End');
    await leave(id, 'start');
    assert.equal((await leave(id, 'end')).status, 200);
    assert.equal(await statusOf(id), 'Active');
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Active', Slack: 'Active' });
    assert.equal((await hr.get('/api/employees/' + id)).data.latestEvent.type, 'Leave ended');
  });

  test('Refused: ending leave that has not started, starting twice, Pending employee, wrong action', async () => {
    const id = await hire('Leave Rules');
    assert.equal((await leave(id, 'end')).status, 409);
    await leave(id, 'start');
    assert.equal((await leave(id, 'start')).status, 409);
    assert.equal((await leave(id, 'holiday')).status, 400);
    assert.equal((await leave(99999, 'start')).status, 404);
    setFail(app.db, 'Slack', true);
    const pending = await hire('Leave Pending');
    assert.equal((await leave(pending, 'start')).status, 409);
  });

  test('A tool that fails is saved as Failed and stays usable', async () => {
    const id = await hire('Leave Fails');
    setFail(app.db, 'Slack', true);
    await leave(id, 'start');
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Paused', Slack: 'Active' });
    const { latestEvent, results } = (await hr.get('/api/employees/' + id)).data;
    assert.equal(latestEvent.overall_status, 'Failed');
    assert.match(results.find(r => r.platform === 'Slack').message, /could not block access/);
  });
});

describe('PB-16: Search the audit trail', () => {
  test('Shows who, what, when and the result, one row per tool', async () => {
    const id = await hire('Audit Basic');
    const rows = await audit({ search: 'audit basic' });
    assert.deepEqual(rows.map(r => r.platform), ['Google Workspace', 'Slack']);
    assert.equal(rows[0].employee_id, id);
    assert.equal(rows[0].done_by, 'hr@surge.test');
    assert.equal(rows[0].type, 'Hired');
    assert.equal(rows[0].result, 'Success');
    assert.match(rows[0].time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  test('Filters by employee ID, tool and event, and they can be combined', async () => {
    const id = await hire('Audit Filter');
    await leave(id, 'start');
    assert.equal((await audit({ search: id })).length, 4);
    assert.equal((await audit({ search: id, platform: 'Slack' })).length, 2);
    assert.equal((await audit({ search: id, type: 'Leave started' })).length, 2);
    assert.equal((await audit({ search: id, platform: 'Slack', type: 'Leave started' })).length, 1);
    assert.equal((await audit({ search: id, platform: 'GitHub' })).length, 0);
    assert.equal((await audit({ search: '%' })).length, 0, '% is a normal character, not "everything"');
  });

  test("Date range includes both days and uses the viewer's time zone", async () => {
    const id = await hire('Audit Dates');
    // 20:00 UTC on 10 March is 01:30 on 11 March in Sri Lanka (330 minutes ahead)
    app.db.prepare("UPDATE events SET created_at = '2026-03-10 20:00:00' WHERE employee_id = ?").run(id);
    assert.equal((await audit({ search: id, from: '2026-03-10', to: '2026-03-10' })).length, 2);
    assert.equal((await audit({ search: id, from: '2026-03-11' })).length, 0);
    const local = await audit({ search: id, from: '2026-03-11', to: '2026-03-11', tz: 330 });
    assert.equal(local.length, 2);
    assert.equal(local[0].time, '2026-03-11 01:30:00');
  });

  test('Wrong dates are refused', async () => {
    assert.equal((await security.get('/api/audit?from=2026-02-30')).status, 400);
    assert.equal((await security.get('/api/audit?from=2026-03-02&to=2026-03-01')).status, 400);
  });
});

describe('PB-17: Export the audit trail as CSV', () => {
  test('The file has a heading and exactly the filtered rows', async () => {
    const id = await hire('Export Me');
    await hire('Not Exported');
    const rows = await audit({ search: id, platform: 'Slack' });
    const csv = (await security.get(`/api/audit/export.csv?search=${id}&platform=Slack`)).data;
    const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(lines[0], 'Event ID,Time,Done by,Employee ID,Employee,Event,Tool,Result,Error message');
    assert.equal(lines.length, 1 + rows.length);
    assert.equal(lines[1], `${rows[0].event_id},${rows[0].time},hr@surge.test,${id},Export Me,Hired,Slack,Success,`);
  });

  test('Commas, quotes and formulas in a name are safe', async () => {
    const id = await hire('=HYPERLINK("x"), Test');
    const csv = (await security.get('/api/audit/export.csv?search=' + id)).data;
    assert.ok(csv.includes(`,"'=HYPERLINK(""x""), Test",`), csv);
  });
});

describe('PB-19: Manager team view', () => {
  test('Shows only people who report to this manager, with status, accounts and latest event', async () => {
    const mine = await hire('Team Mine', { manager_id: 1 });
    const other = await hire('Team Other', { manager_id: 2 });
    const team = (await manager.get('/api/team')).data;
    assert.ok(!team.some(e => e.id === other));
    const row = team.find(e => e.id === mine);
    assert.equal(row.status, 'Active');
    assert.deepEqual(row.accounts.map(a => a.platform), ['Google Workspace', 'Slack']);
    assert.equal(row.latestEvent.type, 'Hired');
    assert.equal(row.latestEvent.overall_status, 'Success');
    const direct = app.db.prepare('SELECT COUNT(*) AS n FROM employees WHERE manager_id = 1').get().n;
    assert.equal(team.length, direct);
  });

  test('Can be searched by name and filtered by status', async () => {
    const id = await hire('Team Search');
    await leave(id, 'start');
    const found = (await manager.get('/api/team?search=team%20search&status=On%20Leave')).data;
    assert.deepEqual(found.map(e => e.id), [id]);
  });
});

describe("PB-20: Employee 'My Access' page", () => {
  test('Shows only their own accounts', async () => {
    const { employee: me, tools } = (await employee.get('/api/my-access')).data;
    assert.equal(me.full_name, 'Sachini Rathnayake');
    assert.deepEqual(tools.map(x => [x.identifier, x.status]),
      [['sachini.rathnayake@surge.test', 'Active'], ['@sachini.rathnayake', 'Active']]);
  });

  test('A tool without an account is shown as Not ready', async () => {
    const move = app.db.prepare("UPDATE mock_accounts SET employee_id = ? WHERE identifier = '@sachini.rathnayake'");
    move.run(4);   // take Sachini's Slack account away for a moment
    const { tools } = (await employee.get('/api/my-access')).data;
    move.run(5);
    assert.equal(tools.find(x => x.platform === 'Slack').status, 'Not ready');
  });
});

describe('PB-21: IT restrict access to a tool', () => {
  test('Blocks one tool only, can be undone, and both changes are events', async () => {
    const id = await hire('Restrict Me');
    assert.equal((await restrict(id, 'Slack', true)).data.status, 'Restricted');
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Active', Slack: 'Restricted' });
    assert.equal((await restrict(id, 'Slack', true)).status, 409, 'already restricted');
    assert.equal((await restrict(id, 'Slack', false)).data.status, 'Active');
    const rows = await audit({ search: id, platform: 'Slack' });
    assert.deepEqual(rows.map(r => r.type), ['Access restored', 'Access restricted', 'Hired']);
    assert.equal(rows[0].done_by, 'it@surge.test');
  });

  test('Coming back from leave does not remove a restriction', async () => {
    const id = await hire('Restrict Leave');
    await restrict(id, 'Slack', true);
    await leave(id, 'start');
    await leave(id, 'end');
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Active', Slack: 'Restricted' });
  });

  test('If the tool fails, nothing is blocked and the result says so', async () => {
    const id = await hire('Restrict Fails');
    setFail(app.db, 'Slack', true);
    const r = (await restrict(id, 'Slack', true)).data;
    assert.equal(r.result, 'Failed');
    assert.equal(r.status, 'Active');
  });

  test('Wrong input is refused', async () => {
    const id = await hire('Restrict Input');
    assert.equal((await restrict(id, 'GitHub', true)).status, 404, 'no GitHub account');
    assert.equal((await restrict(99999, 'Slack', true)).status, 404);
    assert.equal((await it.post('/api/access/' + id, { platform: 'Slack' })).status, 400);
  });
});

describe('PB-22: Notify IT when an event fails', () => {
  const alertsFor = async name => (await it.get('/api/dashboard/alerts')).data.filter(a => a.employee === name);

  test('A failure appears, and goes away once the same change works', async () => {
    const id = await hire('Alert Person');
    assert.equal((await alertsFor('Alert Person')).length, 0);
    setFail(app.db, 'Slack', true);
    await restrict(id, 'Slack', true);
    const [alert] = await alertsFor('Alert Person');
    assert.equal(alert.type, 'Access restricted');
    assert.equal(alert.platform, 'Slack');
    resetSwitches(app.db);
    await restrict(id, 'Slack', true);
    assert.equal((await alertsFor('Alert Person')).length, 0);
  });

  test('A failed hire stays in the notice', async () => {
    setFail(app.db, 'Slack', true);
    await hire('Alert Hire');
    assert.equal((await alertsFor('Alert Hire')).length, 1);
  });
});

describe('Roles', () => {
  test('Each new address only answers its own role', async () => {
    const clients = { hr, it, security, manager, employee };
    const allowed = {
      '/api/audit': 'security', '/api/audit/export.csv': 'security', '/api/access': 'it',
      '/api/dashboard/alerts': 'it', '/api/team': 'manager', '/api/my-access': 'employee',
    };
    for (const [url, role] of Object.entries(allowed)) {
      for (const [name, c] of Object.entries(clients)) {
        assert.equal((await c.get(url)).status, name === role ? 200 : 403, `${name} ${url}`);
      }
    }
    for (const c of [it, security, manager, employee]) {
      assert.equal((await c.post('/api/employees/1/leave', { action: 'start' })).status, 403);
    }
    for (const c of [hr, security, manager, employee]) {
      assert.equal((await c.post('/api/access/1', { platform: 'Slack', restricted: true })).status, 403);
    }
  });
});
