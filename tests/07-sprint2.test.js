// Sprint 2 features. Only what already exists in the code is tested; the rest are "todo" tests,
// which show up in the results as reminders but do not count as failures.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, loginAs, newHire } = require('./helpers');

let app, hr;
before(async () => { app = await startApp('empty'); hr = await loginAs(app.base, 'hr'); });
after(async () => { await app.stop(); });

describe('Sprint 2 features (not in the Sprint 1 test cases)', () => {
  // --- What exists today ---

  test('every event gets its own unique event ID (base for ignoring duplicates)', async () => {
    await hr.post('/api/employees', newHire({ full_name: 'Uid One' }));
    await hr.post('/api/employees', newHire({ full_name: 'Uid Two' }));
    const uids = app.db.prepare('SELECT event_uid FROM events').all().map(r => r.event_uid);
    assert.equal(new Set(uids).size, uids.length);
  });

  test('the database refuses a second event with the same event ID', () => {
    const ev = app.db.prepare('SELECT * FROM events LIMIT 1').get();
    assert.throws(
      () => app.db.prepare(`INSERT INTO events (event_uid, type, employee_id, payload, created_by, overall_status)
        VALUES (?, 'Hired', ?, '{}', 1, 'Pending')`).run(ev.event_uid, ev.employee_id),
      /UNIQUE constraint failed: events\.event_uid/);
  });

  test('an event type that no platform handles yet stays Pending (Exited before Sprint 2)', () => {
    const { publishEvent } = require('../src/services/eventService');
    const emp = app.db.prepare('SELECT * FROM employees LIMIT 1').get();
    const id = publishEvent('Exited', emp, 1);
    assert.equal(app.db.prepare('SELECT overall_status FROM events WHERE id = ?').get(id).overall_status, 'Pending');
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM platform_results WHERE event_id = ?').get(id).n, 0);
  });

  // --- Not built yet (Sprint 2) ---

  test.todo('retry re-runs only the failed platform (POST /api/events/:id/retry)');
  test.todo('retry turns the employee Active once every platform has succeeded');
  test.todo('a duplicate event (same event ID sent twice) is ignored, not processed again');
  test.todo('an out-of-order event (e.g. Exited before Hired) is held until the earlier event arrives');
  test.todo('an Exited event removes access on every platform');
  test.todo('if removing access fails on any platform, the status is "Access Removal Incomplete"');
  test.todo('role, team and manager change events update the accounts (e.g. new Slack channel)');
  test.todo('GitHub and Payroll connectors');
});
