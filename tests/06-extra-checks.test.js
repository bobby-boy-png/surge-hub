// Extra checks that are not in "Sprint 1 - Test Cases.docx" but protect rules the app follows.
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, loginAs, newHire, actual } = require('./helpers');

let app, hr, it;
before(async () => {
  app = await startApp('empty');
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
});
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

describe('Extra checks (not in the test case document)', () => {
  test('X-01 Invalid values are refused: impossible date, unknown manager', async t => {
    const r = await hr.post('/api/employees', newHire({ date_of_joining: '2026-02-30', manager_id: 999 }));
    assert.equal(r.status, 400);
    assert.equal(r.data.errors.date_of_joining, 'Must be a real date in YYYY-MM-DD format');
    assert.equal(r.data.errors.manager_id, 'This manager does not exist');
    actual(t, JSON.stringify(r.data.errors));
  });

  test('X-02 The same person (name, team, joining date) cannot be added twice', async t => {
    await hr.post('/api/employees', newHire());
    const again = await hr.post('/api/employees', newHire({ full_name: 'tharindu silva', team: 'ENGINEERING' }));
    assert.equal(again.status, 409);
    actual(t, again.data.error);
  });

  test('X-03 An employee cannot be their own manager, or managed by someone who reports to them', async t => {
    const boss = (await hr.post('/api/employees', newHire({ full_name: 'Boss Person' }))).data.id;
    const report = (await hr.post('/api/employees', newHire({ full_name: 'Report Person', manager_id: boss }))).data.id;
    const form = manager_id => ({ position: 'Software Engineer', team: 'Engineering', manager_id, date_of_joining: '2026-12-07' });
    const self = await hr.put('/api/employees/' + boss, form(boss));
    const loop = await hr.put('/api/employees/' + boss, form(report));
    assert.equal(self.data.errors.manager_id, 'An employee cannot be their own manager');
    assert.match(loop.data.errors.manager_id, /reports to this employee/);
    actual(t, `own manager: "${self.data.errors.manager_id}"; loop: "${loop.data.errors.manager_id}"`);
  });

  test('X-04 A team name with spaces becomes a Slack channel with hyphens', async t => {
    const r = await hr.post('/api/employees', newHire({ full_name: 'Dilan Data', team: 'Data Science' }));
    const slack = (await hr.get('/api/mock/accounts')).data.find(a => a.employee_id === r.data.id && a.platform === 'Slack');
    assert.deepEqual(slack.channels.split(','), ['#general', '#data-science']);
    actual(t, slack.channels);
  });

  test('X-05 An event that does not exist gives 404', async t => {
    const r = await it.get('/api/events/99999');
    assert.equal(r.status, 404);
    actual(t, `${r.status} "${r.data.error}"`);
  });
});
