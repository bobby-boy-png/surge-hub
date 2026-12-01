// Small helpers shared by every page.
async function api(url, options = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options,
    body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) location.href = '/index.html';
  return { ok: res.ok, status: res.status, data };
}
async function renderHeader() {
  const { data: me } = await api('/api/auth/me');
  if (!me) { location.href = '/index.html'; return; }
  const links = { hr: '<a href="/employees.html">Employees</a>', it: '<a href="/dashboard.html">Dashboard</a><a href="/events.html">Event Log</a>' };
  document.querySelector('header').innerHTML =
    `<strong>Surge Hub</strong>${links[me.role] || ''}<span class="right">${me.email} (${me.role}) <a href="#" id="logout">Log out</a></span>`;
  document.getElementById('logout').onclick = async e => { e.preventDefault(); await api('/api/auth/logout', { method: 'POST' }); location.href = '/index.html'; };
  return me;
}
