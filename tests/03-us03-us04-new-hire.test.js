// US-03: New hire creates Gmail and Slack accounts (TC-18 to TC-26, TC-42)
// US-04: Account results on the employee page (TC-27 to TC-31)
// From "Sprint 1 - Test Cases.docx". US-04 uses the employees created in US-03, so both are in this file.
// Precondition: database has only the test users. All switches OFF unless stated.
const { describe, test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, resetSwitches, setFail, loginAs, newHire, actual } = require('./helpers');

let app, hr, it;
const ids = {};          // employee IDs created by earlier tests
const events = {};       // event IDs created by earlier tests
before(async () => {
  app = await startApp('empty');
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
});
after(async () => { await app.stop(); });
beforeEach(() => resetSwitches(app.db));

const countEvents = () => app.db.prepare('SELECT COUNT(*) AS n FROM events').get().n;
const countAccounts = () => app.db.prepare('SELECT COUNT(*) AS n FROM mock_accounts').get().n;
const accountsOf = async (id, platform) =>
  (await hr.get('/api/mock/accounts')).data.filter(a => a.employee_id === id && a.platform === platform);
const result = (results, platform) => results.find(x => x.platform === platform);

describe('US-03: New hire creates Gmail and Slack accounts', () => {
  test('TC-18 (AC 3.1) Hired event is published: exactly one, with event ID and time', async t => {
    const r = await hr.post('/api/employees', newHire());
    assert.equal(r.status, 201);
    ids.tharindu = r.data.id;
    events.tharindu = r.data.eventId;
    const log = (await it.get('/api/events')).data.filter(e => e.employee === 'Tharindu Silva');
    assert.equal(log.length, 1);
    assert.equal(log[0].type, 'Hired');
    assert.ok(log[0].id && log[0].created_at);
    actual(t, `one "${log[0].type}" event for Tharindu Silva: event ${log[0].id} at ${log[0].created_at} (UTC)`);
  });

  test('TC-19 (AC 3.2) Gmail account is created: tharindu.silva@surge.test', async t => {
    const gmail = await accountsOf(ids.tharindu, 'Google Workspace');
    assert.deepEqual(gmail.map(a => a.identifier), ['tharindu.silva@surge.test']);
    actual(t, `one Gmail account: ${gmail[0].identifier}`);
  });

  test('TC-20 (AC 3.2) Duplicate address gets a number: tharindu.silva2@surge.test', async t => {
    // Same name, team and date is refused as the same person, so the second Tharindu Silva joins on another date
    const r = await hr.post('/api/employees', newHire({ date_of_joining: '2026-12-21' }));
    assert.equal(r.status, 201);
    const second = await accountsOf(r.data.id, 'Google Workspace');
    const first = await accountsOf(ids.tharindu, 'Google Workspace');
    assert.equal(second[0].identifier, 'tharindu.silva2@surge.test');
    assert.equal(first[0].identifier, 'tharindu.silva@surge.test', 'first account unchanged');
    actual(t, `new account ${second[0].identifier}; first account still ${first[0].identifier}`);
  });

  test('TC-21 (AC 3.3) Slack account and channels: #general and #engineering', async t => {
    const slack = await accountsOf(ids.tharindu, 'Slack');
    assert.equal(slack.length, 1);
    assert.deepEqual(slack[0].channels.split(','), ['#general', '#engineering']);
    actual(t, `one Slack account ${slack[0].identifier} in ${slack[0].channels}`);
  });

  test('TC-22 (AC 3.3, 3.5) Status becomes Active: Sanduni in #general and #hr', async t => {
    const r = await hr.post('/api/employees', newHire({ full_name: 'Sanduni Perera', position: 'HR Executive', team: 'HR', manager_id: 2 }));
    assert.equal(r.status, 201);
    const row = (await hr.get('/api/employees')).data.find(e => e.id === r.data.id);
    const slack = await accountsOf(r.data.id, 'Slack');
    assert.equal(row.status, 'Active');
    assert.deepEqual(slack[0].channels.split(','), ['#general', '#hr']);
    actual(t, `Sanduni Perera is ${row.status}, Slack ${slack[0].identifier} in ${slack[0].channels}`);
  });

  test('TC-23 (AC 3.4) Results are saved: Google Workspace and Slack Success', async t => {
    const ev = (await it.get('/api/events/' + events.tharindu)).data;
    assert.equal(result(ev.results, 'Google Workspace').status, 'Success');
    assert.equal(result(ev.results, 'Slack').status, 'Success');
    actual(t, `event ${ev.event.id}: ${ev.results.map(x => `${x.platform} ${x.status}`).join(', ')}`);
  });

  test('TC-24 (AC 3.6) Google fails: Slack Success, Google Failed, status Pending', async t => {
    setFail(app.db, 'Google Workspace', true);
    const r = await hr.post('/api/employees', newHire({ full_name: 'Nimali Dissanayake', position: 'HR Executive', team: 'HR', manager_id: 2 }));
    ids.googleFailed = r.data.id;
    events.googleFailed = r.data.eventId;
    const slack = await accountsOf(r.data.id, 'Slack');
    const emp = (await hr.get('/api/employees/' + r.data.id)).data.employee;
    const ev = (await it.get('/api/events/' + r.data.eventId)).data;
    assert.equal(slack.length, 1, 'Slack account created');
    assert.equal(result(ev.results, 'Slack').status, 'Success');
    assert.equal(result(ev.results, 'Google Workspace').status, 'Failed');
    assert.match(result(ev.results, 'Google Workspace').message, /simulated connection error/);
    assert.equal(emp.status, 'Pending');
    actual(t, `Slack ${slack[0].identifier} created (Success); Google Failed: "${result(ev.results, 'Google Workspace').message}"; status ${emp.status}`);
  });

  test('TC-25 (AC 3.6) Slack fails: Gmail Success, Slack Failed, status Pending', async t => {
    setFail(app.db, 'Slack', true);
    const r = await hr.post('/api/employees', newHire({ full_name: 'Kavindu Jayawardena', position: 'QA Engineer', date_of_joining: '2026-12-14' }));
    const gmail = await accountsOf(r.data.id, 'Google Workspace');
    const emp = (await hr.get('/api/employees/' + r.data.id)).data.employee;
    const ev = (await it.get('/api/events/' + r.data.eventId)).data;
    assert.equal(gmail[0].identifier, 'kavindu.jayawardena@surge.test');
    assert.equal(result(ev.results, 'Google Workspace').status, 'Success');
    assert.equal(result(ev.results, 'Slack').status, 'Failed');
    assert.match(result(ev.results, 'Slack').message, /simulated connection error/);
    assert.equal(emp.status, 'Pending');
    actual(t, `Gmail ${gmail[0].identifier} created (Success); Slack Failed: "${result(ev.results, 'Slack').message}"; status ${emp.status}`);
  });

  test('TC-26 (AC 3.7) Rejected form creates nothing', async t => {
    const eventsBefore = countEvents(), accountsBefore = countAccounts();
    const r = await hr.post('/api/employees', newHire({ full_name: 'Not Saved', position: '' }));
    assert.equal(r.status, 400);
    assert.equal(r.data.errors.position, 'Required');
    assert.equal(countEvents(), eventsBefore, 'no new event');
    assert.equal(countAccounts(), accountsBefore, 'no new accounts');
    actual(t, `Position blank: "${r.data.errors.position}", not saved; events still ${eventsBefore}, accounts still ${accountsBefore}`);
  });

  test('TC-42 (AC 3.6) Both platforms fail: one failed event with an error for each', async t => {
    setFail(app.db, 'Google Workspace', true);
    setFail(app.db, 'Slack', true);
    const failedBefore = (await it.get('/api/dashboard')).data.failed;
    const r = await hr.post('/api/employees', newHire({ full_name: 'Amaya Fernando', date_of_joining: '2026-12-14' }));
    const ev = (await it.get('/api/events/' + r.data.eventId)).data;
    for (const x of ev.results) {
      assert.equal(x.status, 'Failed', x.platform);
      assert.match(x.message, /simulated connection error/);
    }
    const emp = (await hr.get('/api/employees/' + r.data.id)).data.employee;
    assert.equal(emp.status, 'Pending');
    const failedAfter = (await it.get('/api/dashboard')).data.failed;
    assert.equal(failedAfter, failedBefore + 1, 'one failed event, not two');
    actual(t, `both Failed with an error each; status ${emp.status}; Dashboard failed ${failedBefore} -> ${failedAfter}`);
  });
});

describe('US-04: Account results on the employee page', () => {
  test('TC-27 (AC 4.1) Employee details: name, position, team, manager, start date, status, latest event', async t => {
    const d = (await hr.get('/api/employees/' + ids.tharindu)).data;
    const e = d.employee;
    for (const key of ['full_name', 'position', 'team', 'manager', 'date_of_joining', 'status']) assert.ok(e[key], key);
    assert.equal(d.latestEvent.type, 'Hired');
    actual(t, `${e.full_name}, ${e.position}, ${e.team}, manager ${e.manager}, joins ${e.date_of_joining}, ${e.status}, latest event ${d.latestEvent.type} (${d.latestEvent.overall_status})`);
  });

  test('TC-28 (AC 4.2) Result for each tool: both Success', async t => {
    const { results } = (await hr.get('/api/employees/' + ids.tharindu)).data;
    assert.equal(result(results, 'Google Workspace').status, 'Success');
    assert.equal(result(results, 'Slack').status, 'Success');
    actual(t, results.map(x => `${x.platform} ${x.status}`).join(', '));
  });

  test('TC-29 (AC 4.3) Failed result message (employee from TC-24)', async t => {
    const { results } = (await hr.get('/api/employees/' + ids.googleFailed)).data;
    const google = result(results, 'Google Workspace');
    assert.equal(google.status, 'Failed');
    assert.equal(google.message, 'Google Workspace account creation failed: simulated connection error');
    assert.equal(result(results, 'Slack').status, 'Success');
    actual(t, `Google Workspace Failed: "${google.message}"; Slack Success`);
  });

  test('TC-30 (AC 4.4) Open any employee: each has its own page and details', async t => {
    const list = (await hr.get('/api/employees')).data.slice(-3);
    for (const row of list) {
      const e = (await hr.get('/api/employees/' + row.id)).data.employee;
      assert.equal(e.id, row.id);
      assert.equal(e.full_name, row.full_name);
    }
    actual(t, `opened ${list.map(e => `${e.id} ${e.full_name}`).join(', ')}, each with its own details`);
  });

  test('TC-31 (AC 4.5) Matches the event log (employee from TC-24)', async t => {
    const page = (await hr.get('/api/employees/' + ids.googleFailed)).data;
    const log = (await it.get('/api/events/' + events.googleFailed)).data;
    assert.equal(page.latestEvent.id, log.event.id);
    assert.deepEqual(page.results, log.results);
    actual(t, `employee page and event ${log.event.id} show the same results and messages`);
  });
});
