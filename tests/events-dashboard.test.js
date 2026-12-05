// US-05 and US-06: Event Log and IT Dashboard
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, setFail, loginAs, newHire } = require('./helpers');

let app, hr, it;
before(async () => {
  app = await startApp('empty');
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
});
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

test('with no events the dashboard shows 0 everywhere (TC-37)', async () => {
  const d = (await it.get('/api/dashboard')).data;
  assert.deepEqual(d, { total: 0, successful: 0, failed: 0, pending: 0 });
  assert.deepEqual((await it.get('/api/events')).data, []);
});

test('the log lists events newest first with ID, type, employee, time and status (TC-32)', async () => {
  // Three hires: one succeeds, one fails, one succeeds
  await hr.post('/api/employees', newHire({ full_name: 'First Hire' }));
  setFail(app.db, 'Google Workspace', true);
  await hr.post('/api/employees', newHire({ full_name: 'Second Hire' }));
  setFail(app.db, 'Google Workspace', false);
  await hr.post('/api/employees', newHire({ full_name: 'Third Hire' }));

  const log = (await it.get('/api/events')).data;
  assert.deepEqual(log.map(e => e.employee), ['Third Hire', 'Second Hire', 'First Hire']);
  const ids = log.map(e => e.id);
  assert.deepEqual(ids, [...ids].sort((a, b) => b - a), 'newest (highest ID) first');
  for (const key of ['id', 'type', 'employee', 'created_at', 'overall_status']) assert.ok(key in log[0], key);
});

test('overall status is Success when all succeed and Failed when one fails (TC-33)', async () => {
  const log = (await it.get('/api/events')).data;
  assert.equal(log.find(e => e.employee === 'First Hire').overall_status, 'Success');
  assert.equal(log.find(e => e.employee === 'Second Hire').overall_status, 'Failed');
});

test('an event shows each platform result, with the error only for the failed one (TC-34, TC-40)', async () => {
  const log = (await it.get('/api/events')).data;
  const failed = (await it.get('/api/events/' + log.find(e => e.employee === 'Second Hire').id)).data;
  assert.equal(failed.results.find(x => x.platform === 'Google Workspace').message, 'Google Workspace account creation failed: simulated connection error');
  assert.equal(failed.results.find(x => x.platform === 'Slack').message, null);
  const ok = (await it.get('/api/events/' + log.find(e => e.employee === 'First Hire').id)).data;
  for (const x of ok.results) { assert.equal(x.status, 'Success'); assert.equal(x.message, null); }
  assert.equal((await it.get('/api/events/99999')).status, 404);
});

test('the log can be filtered by status (TC-35)', async () => {
  const all = (await it.get('/api/events')).data;
  for (const status of ['Failed', 'Success']) {
    const list = (await it.get('/api/events?status=' + status)).data;
    assert.ok(list.length >= 1);
    for (const e of list) assert.equal(e.overall_status, status);
  }
  assert.deepEqual((await it.get('/api/events?status=Pending')).data, []);
  assert.equal((await it.get('/api/events?status=')).data.length, all.length, 'All shows every event');
});

test('the log is read-only: no edit, delete or retry (TC-36)', async () => {
  const id = (await it.get('/api/events')).data[0].id;
  for (const [method, url] of [['PUT', `/api/events/${id}`], ['DELETE', `/api/events/${id}`], ['POST', `/api/events/${id}/retry`]]) {
    const res = await fetch(app.base + url, { method });
    assert.equal(res.status, 404, `${method} ${url} does not exist`);
  }
});

test('only IT can open the Event Log and Dashboard (TC-06)', async () => {
  assert.equal((await hr.get('/api/events')).status, 403);
  assert.equal((await hr.get('/api/dashboard')).status, 403);
});

test('dashboard totals add up and match the Event Log (TC-38)', async () => {
  const d = (await it.get('/api/dashboard')).data;
  assert.equal(d.total, d.successful + d.failed + d.pending);
  const log = (await it.get('/api/events')).data;
  assert.equal(d.total, log.length);
  for (const [key, status] of [['successful', 'Success'], ['failed', 'Failed'], ['pending', 'Pending']]) {
    assert.equal(d[key], log.filter(e => e.overall_status === status).length, key);
  }
});

test('dashboard updates after a new hire (TC-39)', async () => {
  const before = (await it.get('/api/dashboard')).data;
  await hr.post('/api/employees', newHire({ full_name: 'Fourth Hire' }));
  const after = (await it.get('/api/dashboard')).data;
  assert.equal(after.total, before.total + 1);
  assert.equal(after.successful, before.successful + 1);
  assert.equal(after.failed, before.failed);
});
