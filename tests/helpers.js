// Shared helpers for the automated tests (not a test file itself).
// Each test file runs in its own Node process, so each one gets its own fresh database and server.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PASSWORD = 'Test@1234';

// Creates a temporary database, seeds it, and starts the app on a random free port.
// mode 'empty' = npm run seed:empty (the 5 test logins and their 5 staff, no events)
// mode 'full'  = npm run seed      (the demo data, including 3 events)
// Returns { base, db, stop }: base is the server address, db the open database, stop() shuts it all down.
async function startApp(mode = 'empty') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surge-test-'));
  process.env.DB_FILE = path.join(dir, 'test.db');        // never data/hub.db

  // Seed in a separate process, exactly like "npm run seed:empty" would
  const args = [path.join(ROOT, 'src', 'seed.js')];
  if (mode === 'empty') args.push('--empty');
  execFileSync(process.execPath, args, { env: process.env, stdio: 'ignore' });

  const app = require(path.join(ROOT, 'server.js'));       // server.js does not listen when required
  const db = require(path.join(ROOT, 'src', 'db.js'));
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function stop() {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { base, db, stop };
}

// Turns both mock failure switches off (call before each test).
function resetSwitches(db) {
  db.prepare('UPDATE mock_settings SET fail_on = 0').run();
}

// Turns a mock platform's failure switch on or off ('Google Workspace' or 'Slack').
function setFail(db, platform, on) {
  db.prepare('UPDATE mock_settings SET fail_on = ? WHERE platform = ?').run(on ? 1 : 0, platform);
}

// A small browser-like client: remembers the session cookie between requests.
function client(base) {
  let cookie = '';
  async function request(method, url, body) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const setCookie = res.headers.getSetCookie();
    if (setCookie.length) cookie = setCookie.map(c => c.split(';')[0]).join('; ');
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }
  return {
    get: url => request('GET', url),
    post: (url, body) => request('POST', url, body),
    put: (url, body) => request('PUT', url, body),
    login: (email, password = PASSWORD) => request('POST', '/api/auth/login', { email, password }),
    logout: () => request('POST', '/api/auth/logout', {}),
  };
}

// Logs in a new client as one of the test users: 'hr', 'it', 'security', 'manager' or 'employee'.
async function loginAs(base, role) {
  const c = client(base);
  const r = await c.login(`${role}@surge.test`);
  if (r.status !== 200) throw new Error(`Could not log in as ${role}: ${r.status}`);
  return c;
}

// A valid new-hire form. Chamara Wickramasinghe (employee 1) is the manager in the empty seed.
function newHire(changes = {}) {
  return { full_name: 'Tharindu Silva', position: 'Software Engineer', team: 'Engineering', manager_id: 1, date_of_joining: '2026-12-07', ...changes };
}

// ---------- Checks on the page code ----------
// The tests run without a browser, so what a page shows is checked by reading the page code in public/.
const readPublic = file => fs.readFileSync(path.join(ROOT, 'public', file), 'utf8');

// The home page the login page sends a role to (homeFor() in public/app.js)
function homeFor(role) {
  const code = readPublic('app.js').match(/function homeFor\(role\) \{[\s\S]*?\n\}/)[0];
  return new Function(code + '; return homeFor;')()(role);
}

// The menu links a role sees, e.g. ['Dashboard', 'Event Log'] (renderHeader() in public/app.js)
function menuFor(role) {
  const literal = readPublic('app.js').match(/const links = (\{[\s\S]*?\})\[me\.role\]/)[1];
  const links = new Function('return ' + literal)()[role] || [];
  return links.map(([, text]) => text);
}

// The roles a page lets in, from its renderHeader([...]) call, e.g. pageRoles('dashboard.html') -> ['it']
function pageRoles(file) {
  const m = readPublic(file).match(/renderHeader\(\[([^\]]*)\]\)/);
  return m ? [...m[1].matchAll(/'([a-z]+)'/g)].map(x => x[1]) : [];
}

// Writes the "Actual result" line under a test in the output, like the Actual result column in the document
function actual(t, text) { t.diagnostic('Actual: ' + text); }

module.exports = { startApp, resetSwitches, setFail, client, loginAs, newHire, ROOT, readPublic, homeFor, menuFor, pageRoles, actual };
