// US-06: IT dashboard (TC-37 to TC-39 in "Sprint 1 - Test Cases.docx")
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, setFail, resetSwitches, loginAs, newHire, actual } = require('./helpers');

let app, hr, it;
before(async () => {
  app = await startApp('empty');
  hr = await loginAs(app.base, 'hr');
  it = await loginAs(app.base, 'it');
});
after(async () => { await app.stop(); });

const show = d => `Total ${d.total}, Successful ${d.successful}, Failed ${d.failed}, Pending ${d.pending}`;

describe('US-06: IT dashboard', () => {
  test('TC-37 (AC 6.4) Empty dashboard: all 0', async t => {
    const d = (await it.get('/api/dashboard')).data;
    assert.deepEqual(d, { total: 0, successful: 0, failed: 0, pending: 0 });
    actual(t, show(d));
  });

  test('TC-38 (AC 6.1, 6.2) Totals match the log', async t => {
    // Precondition: several events, including one failed
    await hr.post('/api/employees', newHire());
    setFail(app.db, 'Google Workspace', true);
    await hr.post('/api/employees', newHire({ full_name: 'Sanduni Perera', position: 'HR Executive', team: 'HR', manager_id: 2 }));
    resetSwitches(app.db);
    await hr.post('/api/employees', newHire({ full_name: 'Kavindu Jayawardena', date_of_joining: '2026-12-14' }));

    const d = (await it.get('/api/dashboard')).data;
    const log = (await it.get('/api/events')).data;
    const count = s => log.filter(e => e.overall_status === s).length;
    assert.equal(d.total, d.successful + d.failed + d.pending);
    assert.equal(d.total, log.length);
    assert.equal(d.successful, count('Success'));
    assert.equal(d.failed, count('Failed'));
    assert.equal(d.pending, count('Pending'));
    assert.ok(d.failed >= 1);
    actual(t, `${show(d)}; Event Log has ${count('Success')} Success, ${count('Failed')} Failed, ${count('Pending')} Pending`);
  });

  test('TC-39 (AC 6.3) Numbers update after a successful hire', async t => {
    const before = (await it.get('/api/dashboard')).data;
    await hr.post('/api/employees', newHire({ full_name: 'Nimali Dissanayake', date_of_joining: '2027-01-04' }));
    const after = (await it.get('/api/dashboard')).data;
    assert.equal(after.total, before.total + 1);
    assert.equal(after.successful, before.successful + 1);
    actual(t, `before: ${show(before)}; after: ${show(after)}`);
  });
});
