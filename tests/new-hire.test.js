// US-03 and US-04: a new hire creates Gmail and Slack accounts, and the results are saved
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

const eventsFor = id => app.db.prepare('SELECT * FROM events WHERE employee_id = ?').all(id);
const countEvents = () => app.db.prepare('SELECT COUNT(*) AS n FROM events').get().n;
const countAccounts = () => app.db.prepare('SELECT COUNT(*) AS n FROM mock_accounts').get().n;
async function accountsOf(id) {
  return (await hr.get('/api/mock/accounts')).data.filter(a => a.employee_id === id);
}

test('saving a new hire publishes exactly one Hired event with ID, employee and time (TC-18)', async () => {
  const r = await hr.post('/api/employees', newHire());
  assert.equal(r.status, 201);
  const events = eventsFor(r.data.id);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'Hired');
  assert.equal(events[0].id, r.data.eventId);
  assert.ok(events[0].event_uid, 'has a unique event ID');
  assert.ok(events[0].created_at, 'has a time');
  const log = (await it.get('/api/events')).data;
  assert.equal(log.filter(e => e.employee === 'Tharindu Silva').length, 1, 'IT sees one event for Tharindu');
});

test('Gmail is firstname.lastname@surge.test, and a taken address gets a number (TC-19, TC-20)', async () => {
  const first = (await hr.get('/api/employees?search=Tharindu')).data[0];
  const gmail1 = (await accountsOf(first.id)).find(a => a.platform === 'Google Workspace');
  assert.equal(gmail1.identifier, 'tharindu.silva@surge.test');

  const second = await hr.post('/api/employees', newHire({ date_of_joining: '2026-12-21' }));   // a different Tharindu Silva
  const gmail2 = (await accountsOf(second.data.id)).find(a => a.platform === 'Google Workspace');
  assert.equal(gmail2.identifier, 'tharindu.silva2@surge.test');
  const again = (await accountsOf(first.id)).find(a => a.platform === 'Google Workspace');
  assert.equal(again.identifier, 'tharindu.silva@surge.test', 'first account unchanged');
});

test('Slack joins #general and the team channel (TC-21, TC-22)', async () => {
  const eng = (await hr.get('/api/employees?search=Tharindu')).data[0];
  const slack = (await accountsOf(eng.id)).find(a => a.platform === 'Slack');
  assert.equal(slack.identifier, '@tharindu.silva');
  assert.deepEqual(slack.channels.split(','), ['#general', '#engineering']);

  const hrHire = await hr.post('/api/employees', newHire({ full_name: 'Sanduni Perera', position: 'HR Executive', team: 'HR', manager_id: 2 }));
  const hrSlack = (await accountsOf(hrHire.data.id)).find(a => a.platform === 'Slack');
  assert.deepEqual(hrSlack.channels.split(','), ['#general', '#hr']);

  const ds = await hr.post('/api/employees', newHire({ full_name: 'Dilan Data', team: 'Data Science' }));
  const dsSlack = (await accountsOf(ds.data.id)).find(a => a.platform === 'Slack');
  assert.deepEqual(dsSlack.channels.split(','), ['#general', '#data-science'], 'spaces become hyphens');
});

test('when both connectors succeed the employee becomes Active (TC-22, TC-23, TC-28)', async () => {
  const r = await hr.post('/api/employees', newHire({ full_name: 'Nimali Dissanayake' }));
  const d = (await hr.get('/api/employees/' + r.data.id)).data;
  assert.equal(d.employee.status, 'Active');
  assert.equal(d.employee.work_email, 'nimali.dissanayake@surge.test');
  assert.equal(d.latestEvent.overall_status, 'Success');
  assert.deepEqual(d.results.map(x => [x.platform, x.status, x.message]),
    [['Google Workspace', 'Success', null], ['Slack', 'Success', null]]);
});

test('Google fails: Slack still Success, status Pending, error saved (TC-24, TC-29)', async () => {
  setFail(app.db, 'Google Workspace', true);
  const r = await hr.post('/api/employees', newHire({ full_name: 'Kasuni Google' }));
  const d = (await hr.get('/api/employees/' + r.data.id)).data;
  assert.equal(d.employee.status, 'Pending');
  assert.equal(d.employee.work_email, null, 'no work email without Gmail');
  assert.equal(d.latestEvent.overall_status, 'Failed');
  const google = d.results.find(x => x.platform === 'Google Workspace');
  const slack = d.results.find(x => x.platform === 'Slack');
  assert.equal(google.status, 'Failed');
  assert.match(google.message, /simulated connection error/);
  assert.equal(slack.status, 'Success');
  const accounts = await accountsOf(r.data.id);
  assert.deepEqual(accounts.map(a => a.platform), ['Slack'], 'only the Slack account exists');
});

test('Slack fails: Gmail still Success and work email kept, status Pending (TC-25)', async () => {
  setFail(app.db, 'Slack', true);
  const r = await hr.post('/api/employees', newHire({ full_name: 'Kavindu Jayawardena' }));
  const d = (await hr.get('/api/employees/' + r.data.id)).data;
  assert.equal(d.employee.status, 'Pending');
  assert.equal(d.employee.work_email, 'kavindu.jayawardena@surge.test');
  assert.equal(d.results.find(x => x.platform === 'Google Workspace').status, 'Success');
  const slack = d.results.find(x => x.platform === 'Slack');
  assert.equal(slack.status, 'Failed');
  assert.equal(slack.message, 'Slack account creation failed: simulated connection error');
});

test('both fail: one Failed event with an error for each platform (TC-42)', async () => {
  setFail(app.db, 'Google Workspace', true);
  setFail(app.db, 'Slack', true);
  const failedBefore = (await it.get('/api/dashboard')).data.failed;
  const r = await hr.post('/api/employees', newHire({ full_name: 'Amaya Fernando' }));
  assert.equal(eventsFor(r.data.id).length, 1, 'one event, not two');
  const ev = (await it.get('/api/events/' + r.data.eventId)).data;
  assert.equal(ev.event.overall_status, 'Failed');
  for (const x of ev.results) {
    assert.equal(x.status, 'Failed', x.platform);
    assert.match(x.message, /simulated connection error/);
  }
  assert.equal((await hr.get('/api/employees/' + r.data.id)).data.employee.status, 'Pending');
  assert.equal((await it.get('/api/dashboard')).data.failed, failedBefore + 1, 'dashboard counts one failed event');
});

test('a rejected form creates no event and no accounts (TC-26)', async () => {
  const events = countEvents(), accounts = countAccounts();
  const r = await hr.post('/api/employees', newHire({ full_name: 'Nobody Saved', position: '' }));
  assert.equal(r.status, 400);
  const dup = await hr.post('/api/employees', newHire());     // a duplicate is rejected too
  assert.equal(dup.status, 409);
  assert.equal(countEvents(), events, 'no new event');
  assert.equal(countAccounts(), accounts, 'no new accounts');
});

test('the employee page data matches the event log (TC-31)', async () => {
  setFail(app.db, 'Google Workspace', true);
  const r = await hr.post('/api/employees', newHire({ full_name: 'Match Check' }));
  const page = (await hr.get('/api/employees/' + r.data.id)).data;
  const log = (await it.get('/api/events/' + r.data.eventId)).data;
  assert.equal(page.latestEvent.id, log.event.id);
  assert.deepEqual(page.results, log.results);
});
