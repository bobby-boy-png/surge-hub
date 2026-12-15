// US-01: Login with roles (TC-01 to TC-08, TC-43 in "Sprint 1 - Test Cases.docx")
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, loginAs, readPublic, homeFor, menuFor, pageRoles, actual } = require('./helpers');

let app;
before(async () => { app = await startApp('empty'); });
after(async () => { await app.stop(); });

describe('US-01: Login with roles', () => {
  test('TC-01 (AC 1.1) HR login: Employees page, menu has Employees only', async t => {
    const hr = client(app.base);
    const r = await hr.login('hr@surge.test');
    assert.equal(r.status, 200);
    assert.equal(r.data.role, 'hr');
    assert.equal(homeFor('hr'), '/employees.html');
    assert.deepEqual(menuFor('hr'), ['Employees']);
    assert.equal((await hr.get('/api/employees')).status, 200);
    actual(t, `logged in as hr, home ${homeFor('hr')}, menu [${menuFor('hr')}]`);
  });

  test('TC-02 (AC 1.1) IT login: Dashboard, menu has Dashboard, Event Log and Access', async t => {
    const it = client(app.base);
    const r = await it.login('it@surge.test');
    assert.equal(r.status, 200);
    assert.equal(r.data.role, 'it');
    assert.equal(homeFor('it'), '/dashboard.html');
    assert.deepEqual(menuFor('it'), ['Dashboard', 'Event Log', 'Access']);
    assert.equal((await it.get('/api/dashboard')).status, 200);
    actual(t, `logged in as it, home ${homeFor('it')}, menu [${menuFor('it')}]`);
  });

  test('TC-03 (AC 1.2) Wrong password and unknown email: "Invalid email or password"', async t => {
    const c = client(app.base);
    const wrong = await c.login('hr@surge.test', 'Wrong123');
    const unknown = await c.login('nobody@surge.test', 'Test@1234');
    for (const r of [wrong, unknown]) {
      assert.equal(r.status, 401);
      assert.equal(r.data.error, 'Invalid email or password');
    }
    assert.equal((await c.get('/api/auth/me')).data, null, 'not logged in');
    actual(t, `both times "${wrong.data.error}", still logged out`);
  });

  test('TC-04 (AC 1.3) Empty fields: asked to fill in both fields', async t => {
    const c = client(app.base);
    for (const [email, password] of [['', ''], ['hr@surge.test', ''], ['', 'Test@1234']]) {
      const r = await c.login(email, password);
      assert.equal(r.status, 400);
      assert.equal(r.data.error, 'Please fill in both fields');
    }
    // The login page checks this before sending anything
    assert.match(readPublic('index.html'), /Please enter your email and password\./);
    assert.equal((await c.get('/api/auth/me')).data, null, 'not logged in');
    actual(t, 'page shows "Please enter your email and password.", server refuses all 3 with 400, still logged out');
  });

  test('TC-05 (AC 1.4) Page while logged out: sent to the login page', async t => {
    const c = client(app.base);
    const r = await c.get('/api/employees');
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'Please log in');
    // Every page calls renderHeader(), which sends a logged-out user to /index.html
    assert.match(readPublic('app.js'), /if \(!me\) \{ location\.href = '\/index\.html'/);
    assert.deepEqual(pageRoles('employees.html'), ['hr']);
    actual(t, 'Employees data refused with 401 "Please log in"; the page redirects to /index.html');
  });

  test('TC-06 (AC 1.5, 5.6, 6.5) HR blocked from IT pages: "Access denied"', async t => {
    const hr = await loginAs(app.base, 'hr');
    for (const url of ['/api/dashboard', '/api/events']) {
      const r = await hr.get(url);
      assert.equal(r.status, 403, url);
      assert.equal(r.data.error, 'Access denied');
    }
    assert.deepEqual(pageRoles('dashboard.html'), ['it']);
    assert.deepEqual(pageRoles('events.html'), ['it']);
    assert.match(readPublic('app.js'), /<h2>Access denied<\/h2>/);
    actual(t, 'Dashboard and Event Log: 403 "Access denied"; both pages only let IT in and show "Access denied"');
  });

  test('TC-07 (AC 1.5) IT blocked from employee pages: "Access denied"', async t => {
    const it = await loginAs(app.base, 'it');
    for (const url of ['/api/employees', '/api/employees/1']) {
      const r = await it.get(url);
      assert.equal(r.status, 403, url);
      assert.equal(r.data.error, 'Access denied');
    }
    assert.equal((await it.post('/api/employees', {})).status, 403, 'cannot add an employee');
    assert.deepEqual(pageRoles('employees.html'), ['hr']);    // the Add Employee form is on this page
    assert.deepEqual(pageRoles('employee.html'), ['hr']);
    actual(t, 'Employees list, employee page and Add Employee: 403 "Access denied"');
  });

  test('TC-08 (AC 1.6) Logout: session ends, Back does not show the employee page', async t => {
    const hr = await loginAs(app.base, 'hr');
    assert.equal((await hr.get('/api/employees')).status, 200);
    assert.equal((await hr.logout()).status, 200);
    assert.equal((await hr.get('/api/auth/me')).data, null);
    // Going Back reloads the page, which asks the server again and is refused, so it goes to the login page
    assert.equal((await hr.get('/api/employees')).status, 401);
    actual(t, 'after logout the old session gets 401, so the page sends the user to the login page');
  });

  test('TC-43 (AC 1.1, 1.5) Other roles log in: their own page, "Access denied" elsewhere', async t => {
    const pages = { security: ['audit.html', 'Audit Trail', 'Leavers'], manager: ['team.html', 'My Team'], employee: ['my-access.html', 'My Access'] };
    for (const [role, [file, ...menu]] of Object.entries(pages)) {
      const c = client(app.base);
      const r = await c.login(`${role}@surge.test`);
      assert.equal(r.status, 200, `${role} logs in`);
      assert.equal(homeFor(role), '/' + file);
      assert.deepEqual(menuFor(role), menu);
      assert.deepEqual(pageRoles(file), [role], `only ${role} can open ${file}`);
      for (const url of ['/api/employees', '/api/dashboard', '/api/events']) {
        const blocked = await c.get(url);
        assert.equal(blocked.status, 403, `${role} ${url}`);
        assert.equal(blocked.data.error, 'Access denied');
      }
      await c.logout();
    }
    actual(t, 'security, manager and employee: own home page and menu links, Employees/Dashboard/Event Log "Access denied"');
  });
});
