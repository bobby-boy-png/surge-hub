// Exit, access removal, retry and leavers: PB-10, PB-11, PB-12 and PB-18 in the product backlog.
// Each test uses its own new employees, so the order does not matter.
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, setFail, loginAs, newHire, pageRoles } = require('./helpers');

let app, hr, it, security, manager, employee, processDueExits, today;
before(async () => {
  app = await startApp('empty');
  ({ processDueExits } = require('../src/services/exitService'));
  today = require('../src/dates').today();
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
  security = await loginAs(app.base, 'security');
  manager = await loginAs(app.base, 'manager');
  employee = await loginAs(app.base, 'employee');
});
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

const FUTURE = '2099-12-31';
const hire = async full_name => (await hr.post('/api/employees', newHire({ full_name, date_of_joining: '2026-01-05' }))).data.id;
const exit = (id, last_working_day) => hr.post(`/api/employees/${id}/exit`, { last_working_day });
const leave = (id, action) => hr.post(`/api/employees/${id}/leave`, { action });
const retry = (eventId, platform) => it.post(`/api/events/${eventId}/retry`, { platform });
const page = async id => (await hr.get('/api/employees/' + id)).data;
const accessOf = async id => Object.fromEntries((await hr.get('/api/mock/accounts')).data
  .filter(a => a.employee_id === id).map(a => [a.platform, a.status]));
const leaver = async id => (await security.get('/api/leavers')).data.find(x => x.id === id);
const alertsFor = async name => (await it.get('/api/dashboard/alerts')).data.filter(a => a.employee === name);
const audit = async filters => (await security.get('/api/audit?' + new URLSearchParams(filters))).data.rows;

describe('PB-10: Exit and access removal', () => {
  test('Recording an exit keeps access until the last working day', async () => {
    const id = await hire('Exit Later');
    const r = await exit(id, FUTURE);
    assert.equal(r.status, 200);
    assert.equal(r.data.exit.state, 'Scheduled');
    const { employee: e, latestEvent, exit: saved } = await page(id);
    assert.equal(e.status, 'Active');
    assert.equal(latestEvent.type, 'Exited');
    assert.equal(latestEvent.overall_status, 'Pending');
    assert.equal(saved.lastWorkingDay, FUTURE);
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Active', Slack: 'Active' });
  });

  test('The daily check does nothing the day before, and removes everything on the day', async () => {
    const id = await hire('Exit On Day');
    await exit(id, '2098-06-15');
    processDueExits('2098-06-14');
    assert.equal((await page(id)).employee.status, 'Active');
    processDueExits('2098-06-15');
    const { employee: e, latestEvent, results } = await page(id);
    assert.equal(e.status, 'Exited');
    assert.equal(latestEvent.overall_status, 'Success');
    assert.deepEqual(results.map(r => [r.platform, r.status]), [['Google Workspace', 'Success'], ['Slack', 'Success']]);
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Removed', Slack: 'Removed' });
    processDueExits('2098-06-16');   // running it again changes nothing
    assert.equal((await page(id)).results.length, 2);
  });

  test('A last working day of today removes access straight away, also during leave', async () => {
    const id = await hire('Exit Today');
    await leave(id, 'start');
    await exit(id, today);
    assert.equal((await page(id)).employee.status, 'Exited');
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Removed', Slack: 'Removed' });
  });

  test('Wrong dates are refused and nothing is saved', async () => {
    const id = await hire('Exit Dates');
    const errorFor = async date => {
      const r = await exit(id, date);
      assert.equal(r.status, 400);
      return r.data.errors.last_working_day;
    };
    assert.equal(await errorFor(''), 'Required');
    assert.equal(await errorFor(undefined), 'Required');
    assert.equal(await errorFor('2026-02-30'), 'Must be a real date in YYYY-MM-DD format');
    assert.equal(await errorFor('2026-01-04'), 'Cannot be before the date of joining');
    assert.equal((await page(id)).exit, null);
  });

  test('Refused: a second exit, a Pending employee, an Exited employee, an unknown ID', async () => {
    const id = await hire('Exit Twice');
    await exit(id, FUTURE);
    assert.equal((await exit(id, FUTURE)).status, 409);
    const gone = await hire('Exit Gone');
    await exit(gone, today);
    assert.equal((await exit(gone, today)).status, 409);
    assert.equal((await exit(99999, today)).status, 404);
    setFail(app.db, 'Slack', true);
    assert.equal((await exit(await hire('Exit Pending'), today)).status, 409);
  });

  test('An Exited employee cannot be edited or chosen as a manager', async () => {
    const id = await hire('Exit Boss');
    await exit(id, today);
    const form = { position: 'QA Engineer', team: 'Engineering', manager_id: 1, date_of_joining: '2026-01-05' };
    assert.equal((await hr.put('/api/employees/' + id, form)).status, 409);
    assert.ok(!(await hr.get('/api/employees/managers')).data.some(m => m.id === id));
    const r = await hr.post('/api/employees', newHire({ full_name: 'Exit Report', manager_id: id }));
    assert.equal(r.data.errors.manager_id, 'This manager has left the company');
  });

  test('A new person with the same name does not get the old address', async () => {
    const id = await hire('Same Name');
    await exit(id, today);
    const next = (await hr.post('/api/employees', newHire({ full_name: 'Same Name' }))).data.id;
    assert.equal((await page(next)).employee.work_email, 'same.name2@surge.test');
  });
});

describe("PB-11: 'Access Removal Incomplete'", () => {
  test('One failed removal: flagged everywhere, not Exited, the other tool is still removed', async () => {
    const id = await hire('Flag Person');
    setFail(app.db, 'Slack', true);
    await exit(id, today);
    const { employee: e, exit: saved } = await page(id);
    assert.equal(e.status, 'Active');
    assert.equal(saved.state, 'Access Removal Incomplete');
    assert.deepEqual(saved.stillHasAccess, ['Slack']);
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Removed', Slack: 'Active' });
    assert.equal((await leaver(id)).state, 'Access Removal Incomplete');
    assert.deepEqual((await alertsFor('Flag Person')).map(a => [a.type, a.platform]), [['Exited', 'Slack']]);
  });

  test('Leave and IT cannot give access back to someone who has left', async () => {
    const id = await hire('Flag Leave');
    await leave(id, 'start');
    await it.post('/api/access/' + id, { platform: 'Slack', restricted: true });
    setFail(app.db, 'Slack', true);
    await exit(id, today);
    resetSwitches(app.db);
    assert.equal((await leave(id, 'end')).status, 409);
    assert.equal((await it.post('/api/access/' + id, { platform: 'Slack', restricted: false })).status, 409);
  });

  test('Leavers with a problem are first in the IT notice', async () => {
    const id = await hire('Flag First');
    setFail(app.db, 'Slack', true);
    await exit(id, today);
    await hire('Newer Failure');
    assert.equal((await it.get('/api/dashboard/alerts')).data[0].type, 'Exited');
  });
});

describe('PB-12: Retry a failed platform', () => {
  test('A failed removal: fails again with the error, then works and clears the flag', async () => {
    const id = await hire('Retry Exit');
    setFail(app.db, 'Slack', true);
    await exit(id, today);
    const eventId = (await page(id)).latestEvent.id;
    const again = await retry(eventId, 'Slack');
    assert.equal(again.data.status, 'Failed');
    assert.match(again.data.message, /could not remove access/);
    assert.equal((await page(id)).exit.state, 'Access Removal Incomplete');
    resetSwitches(app.db);
    assert.equal((await retry(eventId, 'Slack')).data.eventStatus, 'Success');
    const { employee: e, exit: saved, results } = await page(id);
    assert.equal(e.status, 'Exited');
    assert.equal(saved.state, 'Access removed');
    assert.ok(results.every(r => r.status === 'Success' && r.message === null));
    assert.equal((await alertsFor('Retry Exit')).length, 0);
    assert.equal((await leaver(id)).state, 'Access removed');
  });

  test('A failed hire: only Slack runs again, no second Gmail account, then Active', async () => {
    setFail(app.db, 'Slack', true);
    const id = await hire('Retry Hire');
    resetSwitches(app.db);
    const eventId = (await page(id)).latestEvent.id;
    assert.deepEqual((await it.get('/api/events/' + eventId)).data.retryable, ['Slack']);
    assert.equal((await retry(eventId, 'Google Workspace')).status, 409, 'Gmail did not fail');
    assert.equal((await retry(eventId, 'Slack')).status, 200);
    assert.equal((await page(id)).employee.status, 'Active');
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM mock_accounts WHERE employee_id = ?').get(id).n, 2);
    assert.equal((await retry(eventId, 'Slack')).status, 409, 'nothing left to retry');
  });

  test('Both failed: stays Pending until the second one works too, and the work email is saved', async () => {
    setFail(app.db, 'Slack', true);
    setFail(app.db, 'Google Workspace', true);
    const id = await hire('Retry Both');
    resetSwitches(app.db);
    const eventId = (await page(id)).latestEvent.id;
    assert.equal((await retry(eventId, 'Google Workspace')).data.eventStatus, 'Failed');
    assert.equal((await page(id)).employee.status, 'Pending');
    assert.equal((await page(id)).employee.work_email, 'retry.both@surge.test');
    await retry(eventId, 'Slack');
    assert.equal((await page(id)).employee.status, 'Active');
  });

  test('A retried Slack account gets the same name as their Gmail, also for a second person with that name', async () => {
    const slackName = id => app.db.prepare("SELECT identifier FROM mock_accounts WHERE platform = 'Slack' AND employee_id = ?").get(id).identifier;
    for (const [joined, name] of [['2026-01-05', 'retry.name'], ['2026-01-06', 'retry.name2']]) {
      setFail(app.db, 'Slack', true);
      const id = (await hr.post('/api/employees', newHire({ full_name: 'Retry Name', date_of_joining: joined }))).data.id;
      resetSwitches(app.db);
      const { employee: e, latestEvent } = await page(id);
      assert.equal(e.work_email, name + '@surge.test');
      await retry(latestEvent.id, 'Slack');
      assert.equal(slackName(id), '@' + name);
    }
  });

  test('An old failure cannot be retried after a newer change', async () => {
    const id = await hire('Retry Old');
    setFail(app.db, 'Slack', true);
    await leave(id, 'start');
    const eventId = (await page(id)).latestEvent.id;
    resetSwitches(app.db);
    await leave(id, 'end');
    assert.equal((await retry(eventId, 'Slack')).status, 409);
    assert.deepEqual(await accessOf(id), { 'Google Workspace': 'Active', Slack: 'Active' });
  });

  test('Wrong input is refused', async () => {
    assert.equal((await retry(99999, 'Slack')).status, 404);
    const id = await hire('Retry Input');
    const eventId = (await page(id)).latestEvent.id;
    assert.equal((await it.post(`/api/events/${eventId}/retry`)).status, 409);
  });
});

describe('PB-18: Security checks that access is gone', () => {
  test('Each tool shows Removed with a time, or Failed with the error', async () => {
    const id = await hire('Leaver Check');
    setFail(app.db, 'Google Workspace', true);
    await exit(id, today);
    const { platforms, lastWorkingDay } = await leaver(id);
    assert.equal(lastWorkingDay, today);
    const gmail = platforms.find(p => p.platform === 'Google Workspace');
    const slack = platforms.find(p => p.platform === 'Slack');
    assert.equal(gmail.status, 'Failed');
    assert.match(gmail.message, /could not remove access/);
    assert.equal(slack.status, 'Success');
    assert.match(slack.processed_at, /^\d{4}-\d{2}-\d{2} /);
  });

  test('The audit trail keeps the exit, the failure and every retry', async () => {
    const id = await hire('Leaver Audit');
    setFail(app.db, 'Slack', true);
    await exit(id, today);
    const eventId = (await page(id)).latestEvent.id;
    resetSwitches(app.db);
    await retry(eventId, 'Slack');
    const rows = (await audit({ search: id })).filter(r => r.type !== 'Hired')
      .map(r => [r.type, r.platform, r.result, r.done_by].join(' | '));
    assert.deepEqual(rows.sort(), [
      'Exit recorded |  | Success | hr@surge.test',
      'Exited (retry) | Slack | Success | it@surge.test',
      'Exited | Google Workspace | Success | hr@surge.test',
      'Exited | Slack | Failed | hr@surge.test',
    ]);
    assert.equal((await audit({ search: id, type: 'Exited (retry)' })).length, 1);
  });
});

describe('Roles', () => {
  test('Only HR can record an exit, only IT can retry, only Security sees the leavers', async () => {
    const clients = { hr, it, security, manager, employee };
    for (const [name, c] of Object.entries(clients)) {
      if (name !== 'hr') assert.equal((await c.post('/api/employees/5/exit', { last_working_day: today })).status, 403, name);
      if (name !== 'it') assert.equal((await c.post('/api/events/1/retry', { platform: 'Slack' })).status, 403, name);
      assert.equal((await c.get('/api/leavers')).status, name === 'security' ? 200 : 403, name);
    }
    assert.deepEqual(pageRoles('leavers.html'), ['security']);
  });
});
