// Small helpers shared by every page.

// Makes text safe to put inside HTML, so a name like <img src=x onerror=...> is shown as text and never runs.
// Use it on every value that comes from the server or from a user (names, emails, positions, teams, messages).
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Calls the API and returns { ok, status, data }.
async function api(url, options = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options,
    body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await res.json().catch(() => ({}));
  // 401 means "not logged in", so send the user to the login page.
  // Not for the login call itself: there a 401 means "wrong password", and the login page shows that message.
  if (res.status === 401 && url !== '/api/auth/login') location.href = '/index.html';
  return { ok: res.ok, status: res.status, data };
}

// The first page each role sees after logging in.
function homeFor(role) {
  return {
    hr: '/employees.html',
    it: '/dashboard.html',
    security: '/audit.html',
    manager: '/team.html',
    employee: '/my-access.html',
  }[role];
}

// A coloured status label, e.g. badge('Active'). The colour depends on the status.
const BADGE_COLOURS = {
  Active: 'green', Success: 'green',
  Pending: 'amber',
  'On Leave': 'blue',
  Failed: 'red',
  Exited: 'grey',
  // Accounts
  Paused: 'blue',
  Restricted: 'red',
  'Not ready': 'amber',
  Removed: 'grey',
  // Leavers
  Scheduled: 'blue',
  'Access Removal Incomplete': 'red',
  'Access removed': 'green',
};
function badge(status) {
  return `<span class="badge ${BADGE_COLOURS[status] || 'grey'}">${escapeHtml(status)}</span>`;
}

// The database stores times in UTC ("2026-12-02 14:57:19"). This shows them in the viewer's own time zone.
function formatDateTime(utcText) {
  if (!utcText) return '';
  const d = new Date(utcText.replace(' ', 'T') + 'Z');
  if (isNaN(d)) return utcText;
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Shows a YYYY-MM-DD date as e.g. "7 Dec 2026" (no time zone change: it is a calendar date).
function formatDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return isNaN(date) ? isoDate : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Suggestions for the Position field (any other position can still be typed in).
const POSITIONS = ['Engineering Manager', 'Software Engineer', 'Senior Software Engineer', 'QA Engineer',
  'HR Executive', 'IT Administrator', 'Security and Audit Officer'];

// <option> tags for a <datalist>, e.g. the position or team suggestions.
function suggestionOptions(values) {
  return values.map(value => `<option value="${escapeHtml(value)}">`).join('');
}

// Form errors. Each field in a form looks like:
//   <div class="field" data-field="team"> <label/> <input/> <div class="field-error"></div> </div>
function clearFieldErrors(form) {
  form.querySelectorAll('.field').forEach(field => {
    field.classList.remove('invalid');
    field.querySelector('.field-error').textContent = '';
  });
}

// Shows each server error under its own field, e.g. { team: 'Required' }, then puts the cursor in the first one.
function showFieldErrors(form, errors) {
  for (const [name, text] of Object.entries(errors)) {
    const field = form.querySelector(`.field[data-field="${name}"]`);
    if (!field) continue;
    field.classList.add('invalid');
    field.querySelector('.field-error').textContent = text;
  }
  const firstInvalid = form.querySelector('.field.invalid input, .field.invalid select');
  if (firstInvalid) firstInvalid.focus();
}

// Draws the top bar. If allowedRoles is given and the user's role is not in it,
// shows "Access denied" and returns null, so the page knows not to load its data.
async function renderHeader(allowedRoles) {
  const { data: me } = await api('/api/auth/me');
  if (!me) { location.href = '/index.html'; return null; }

  // Menu links for each role. The link for the current page is highlighted.
  const links = {
    hr: [['/employees.html', 'Employees']],
    it: [['/dashboard.html', 'Dashboard'], ['/events.html', 'Event Log'], ['/access.html', 'Access']],
    security: [['/audit.html', 'Audit Trail'], ['/leavers.html', 'Leavers']],
    manager: [['/team.html', 'My Team']],
    employee: [['/my-access.html', 'My Access']],
  }[me.role] || [];
  const here = location.pathname === '/employee.html' ? '/employees.html' : location.pathname;   // detail page belongs to Employees
  const nav = links.map(([href, text]) => `<a href="${href}"${href === here ? ' class="active"' : ''}>${text}</a>`).join('');

  document.querySelector('header').innerHTML = `
    <a class="logo" href="${homeFor(me.role)}"><img src="/img/surge-logo.png" alt="Surge"></a>
    <nav>${nav}</nav>
    <div class="user">
      <span class="email muted">${escapeHtml(me.email)}</span>
      <span class="role">${escapeHtml(me.role)}</span>
      <button class="secondary" id="logout">Log out</button>
    </div>`;
  document.getElementById('logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/index.html'; };

  if (allowedRoles && !allowedRoles.includes(me.role)) {
    document.querySelector('main').innerHTML = `
      <div class="card">
        <h2>Access denied</h2>
        <p class="muted">This page is for a different role. <a href="${homeFor(me.role)}">Go to your home page</a></p>
      </div>`;
    return null;
  }
  return me;
}
