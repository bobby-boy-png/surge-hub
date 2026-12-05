// US-01: Login with roles
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, client, loginAs, ROOT } = require('./helpers');

let app;
before(async () => { app = await startApp('empty'); });
after(async () => { await app.stop(); });

test('all 5 roles can log in and get their own role (TC-01, TC-02, TC-43)', async () => {
  for (const role of ['hr', 'it', 'security', 'manager', 'employee']) {
    const c = client(app.base);
    const r = await c.login(`${role}@surge.test`);
    assert.equal(r.status, 200, `${role} login`);
    assert.equal(r.data.role, role);
    const me = await c.get('/api/auth/me');
    assert.equal(me.data.email, `${role}@surge.test`);
  }
});

test('each role is sent to the right home page (AC 1.1)', () => {
  // homeFor() in public/app.js decides where the login page sends each role
  const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  const homeFor = new Function(appJs.match(/function homeFor\(role\) \{[\s\S]*?\n\}/)[0] + '; return homeFor;')();
  assert.equal(homeFor('hr'), '/employees.html');
  assert.equal(homeFor('it'), '/dashboard.html');
  for (const role of ['security', 'manager', 'employee']) assert.equal(homeFor(role), '/placeholder.html');
});

test('wrong password and unknown email give "Invalid email or password" (TC-03)', async () => {
  const c = client(app.base);
  for (const [email, password] of [['hr@surge.test', 'Wrong123'], ['nobody@surge.test', 'Test@1234']]) {
    const r = await c.login(email, password);
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'Invalid email or password');
  }
  assert.equal((await c.get('/api/auth/me')).data, null, 'still logged out');
});

test('empty email or password is refused (TC-04)', async () => {
  const c = client(app.base);
  for (const [email, password] of [['', ''], ['hr@surge.test', ''], ['', 'Test@1234']]) {
    const r = await c.login(email, password);
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Please fill in both fields');
  }
  assert.equal((await c.get('/api/auth/me')).data, null, 'still logged out');
});

test('logged out: data is refused with 401, and the pages redirect to the login page (TC-05)', async () => {
  const c = client(app.base);
  for (const url of ['/api/employees', '/api/events', '/api/dashboard']) {
    const r = await c.get(url);
    assert.equal(r.status, 401, url);
    assert.equal(r.data.error, 'Please log in');
  }
  // The redirect itself happens in the browser: app.js sends a logged-out user (or any 401) to /index.html
  const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  assert.match(appJs, /if \(!me\) \{ location\.href = '\/index\.html'/);
  assert.match(appJs, /res\.status === 401 && url !== '\/api\/auth\/login'\) location\.href = '\/index\.html'/);
});

test('HR is blocked from the Dashboard and Event Log with "Access denied" (TC-06)', async () => {
  const hr = await loginAs(app.base, 'hr');
  for (const url of ['/api/dashboard', '/api/events']) {
    const r = await hr.get(url);
    assert.equal(r.status, 403, url);
    assert.equal(r.data.error, 'Access denied');
  }
});

test('IT is blocked from the Employees pages with "Access denied" (TC-07)', async () => {
  const it = await loginAs(app.base, 'it');
  for (const url of ['/api/employees', '/api/employees/1', '/api/employees/managers']) {
    const r = await it.get(url);
    assert.equal(r.status, 403, url);
    assert.equal(r.data.error, 'Access denied');
  }
  assert.equal((await it.post('/api/employees', {})).status, 403, 'IT cannot add an employee');
});

test('other roles are blocked from the HR and IT pages (TC-43)', async () => {
  for (const role of ['security', 'manager', 'employee']) {
    const c = await loginAs(app.base, role);
    for (const url of ['/api/employees', '/api/dashboard', '/api/events']) {
      assert.equal((await c.get(url)).status, 403, `${role} ${url}`);
    }
  }
});

test('a page for another role shows "Access denied" (AC 1.5)', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  assert.match(appJs, /<h2>Access denied<\/h2>/);
});

test('logout ends the session (TC-08)', async () => {
  const hr = await loginAs(app.base, 'hr');
  assert.equal((await hr.get('/api/employees')).status, 200);
  assert.equal((await hr.logout()).status, 200);
  assert.equal((await hr.get('/api/auth/me')).data, null);
  assert.equal((await hr.get('/api/employees')).status, 401, 'old session no longer works');
});
