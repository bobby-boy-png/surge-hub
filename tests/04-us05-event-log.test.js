// US-05: Event log (TC-32 to TC-36, TC-40 in "Sprint 1 - Test Cases.docx")
// Precondition: several events exist, including one failed event (as in TC-24).
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, setFail, resetSwitches, loginAs, newHire, readPublic, actual } = require('./helpers');

let app, hr, it;
const events = {};
before(async () => {
  app = await startApp('empty');
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
  // Precondition: a successful hire, the TC-24 failure (Google), and another successful hire
  events.success = (await hr.post('/api/employees', newHire())).data.eventId;
  setFail(app.db, 'Google Workspace', true);
  events.failed = (await hr.post('/api/employees', newHire({ full_name: 'Sanduni Perera', position: 'HR Executive', team: 'HR', manager_id: 2 }))).data.eventId;
  resetSwitches(app.db);
  events.latest = (await hr.post('/api/employees', newHire({ full_name: 'Nimali Dissanayake', date_of_joining: '2027-01-04' }))).data.eventId;
});
after(async () => { await app.stop(); });

describe('US-05: Event log', () => {
  test('TC-32 (AC 5.1) Order and columns: newest first, ID, type, employee, time, status', async t => {
    const log = (await it.get('/api/events')).data;
    assert.equal(log[0].id, events.latest, 'newest at the top');
    const ids = log.map(e => e.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
    for (const key of ['id', 'type', 'employee', 'created_at', 'overall_status']) assert.ok(key in log[0], key);
    assert.match(readPublic('events.html'), /<th>ID<\/th><th>Event<\/th><th>Employee<\/th><th>Time<\/th><th>Status<\/th>/);
    actual(t, `order ${ids.join(', ')}; columns ID, Event, Employee, Time, Status`);
  });

  test('TC-33 (AC 5.2) Overall status: Success, and Failed for the TC-24 event', async t => {
    const log = (await it.get('/api/events')).data;
    const ok = log.find(e => e.id === events.success), bad = log.find(e => e.id === events.failed);
    assert.equal(ok.overall_status, 'Success');
    assert.equal(bad.overall_status, 'Failed');
    actual(t, `event ${ok.id} ${ok.overall_status}; event ${bad.id} ${bad.overall_status}`);
  });

  test('TC-34 (AC 5.3) Event detail: each platform, with the error for the failed one', async t => {
    const ev = (await it.get('/api/events/' + events.failed)).data;
    const google = ev.results.find(x => x.platform === 'Google Workspace');
    const slack = ev.results.find(x => x.platform === 'Slack');
    assert.equal(google.status, 'Failed');
    assert.equal(google.message, 'Google Workspace account creation failed: simulated connection error');
    assert.equal(slack.status, 'Success');
    actual(t, `Google Workspace Failed "${google.message}"; Slack ${slack.status}`);
  });

  test('TC-35 (AC 5.4) Filter by status: Failed, then Success, then All', async t => {
    const all = (await it.get('/api/events')).data;
    const failed = (await it.get('/api/events?status=Failed')).data;
    const success = (await it.get('/api/events?status=Success')).data;
    for (const e of failed) assert.equal(e.overall_status, 'Failed');
    for (const e of success) assert.equal(e.overall_status, 'Success');
    assert.equal(failed.length + success.length, all.length);
    actual(t, `Failed: ${failed.map(e => e.id)}; Success: ${success.map(e => e.id)}; All: ${all.map(e => e.id)}`);
  });

  test('TC-36 (AC 5.5) Events cannot be edited or deleted, and only a failed platform can be retried', async t => {
    for (const [method, url] of [['PUT', `/api/events/${events.failed}`], ['DELETE', `/api/events/${events.failed}`]]) {
      const res = await fetch(app.base + url, { method });
      assert.equal(res.status, 404, `${method} ${url}`);
    }
    const good = await it.post(`/api/events/${events.success}/retry`, { platform: 'Slack' });
    assert.equal(good.status, 409, 'a successful platform cannot be retried');
    const buttons = readPublic('events.html').match(/<button[^>]*>/gi);
    assert.equal(buttons.length, 1, 'Retry is the only button on the Event Log page');
    assert.match(buttons[0], /data-retry/);
    actual(t, 'no edit or delete (404); retrying a successful platform is refused (409); Retry is the only button');
  });

  test('TC-40 (AC 5.3) No error message for a successful event', async t => {
    const ev = (await it.get('/api/events/' + events.success)).data;
    for (const x of ev.results) {
      assert.equal(x.status, 'Success', x.platform);
      assert.equal(x.message, null, x.platform);
    }
    actual(t, ev.results.map(x => `${x.platform} ${x.status}, no message`).join('; '));
  });
});
