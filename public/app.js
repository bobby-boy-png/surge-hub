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

// Draws the top bar. If allowedRoles is given and the user's role is not in it,
// shows "You do not have access to this page" and returns null, so the page knows not to load its data.
async function renderHeader(allowedRoles) {
  const { data: me } = await api('/api/auth/me');
  if (!me) { location.href = '/index.html'; return null; }
  const links = { hr: '<a href="/employees.html">Employees</a>', it: '<a href="/dashboard.html">Dashboard</a><a href="/events.html">Event Log</a>' };
  document.querySelector('header').innerHTML =
    `<strong>Surge Hub</strong>${links[me.role] || ''}<span class="right">${escapeHtml(me.email)} (${escapeHtml(me.role)}) <a href="#" id="logout">Log out</a></span>`;
  document.getElementById('logout').onclick = async e => { e.preventDefault(); await api('/api/auth/logout', { method: 'POST' }); location.href = '/index.html'; };

  if (allowedRoles && !allowedRoles.includes(me.role)) {
    document.querySelector('main').innerHTML = '<div class="card err">You do not have access to this page.</div>';
    return null;
  }
  return me;
}
