# Surge Employee Lifecycle Hub

## Beginner-friendly code guide

The app has three simple parts:

1. **Web pages** are in `public/`. The browser loads an HTML page, calls the API, and writes results into the page.
2. **API routes** are in `src/routes/`. A route receives a request, reads or changes the database, and sends JSON back.
3. **Database helpers** are in `src/services/` and `src/connectors/`. They contain repeatable work such as publishing events or creating mock accounts.

When a page stops working, follow the request from the browser page to its route, then to the matching service and database table:

```text
public/employee.html
  -> src/routes/employees.js
  -> src/services/eventService.js
  -> src/connectors/mockPlatforms.js
  -> src/db.js / data/hub.db
```

Useful beginner rules:
- Start with `server.js` to see how the app is assembled.
- Read route files as `GET` means read, `POST` means create/action, and `PUT` means update.
- Route files should stay thin: validate input, ask a service for work, and send a response.
- Database SQL is stored in `src/schema.sql`; the app opens the database in `src/db.js`.
- Names from the server must be escaped before being inserted into HTML with `escapeHtml()` in `public/app.js`.

HR adds a new hire once, and the Hub sets them up everywhere else: it publishes a **Hired** event, creates their Gmail (Google Workspace) and Slack accounts, and records what each platform did. IT watches those events and sees any failures.

Built with Node.js, Express and SQLite, with plain HTML/CSS/JS pages (no framework, no build step). The platforms are **mock versions**: nothing real is created in Google or Slack.

Status: **Sprint 1 done.** New hires, leave, tool restrictions and exits publish events, and IT can retry a failed platform; role changes, GitHub and Payroll come in Sprint 2; see [Known limitations](#known-limitations) and the [TODO](#todo-for-the-team).

## Run it
1. Install Node.js (version 20 or newer) from nodejs.org.
2. Open a terminal in this folder and run:
   - `npm install`      (downloads the libraries, once)
   - `npm run seed`     (creates the database and fills it with dummy data)
   - `npm start`        (starts the app)
3. Open http://localhost:3000 and log in.

### Test logins (password for all: `Test@1234`)
| Email | Role | Lands on |
|---|---|---|
| hr@surge.test | HR | Employees |
| it@surge.test | IT | Dashboard |
| security@surge.test | Security | Audit Trail |
| manager@surge.test | Manager | My Team |
| employee@surge.test | Employee | My Access |

These are **test accounts with a published password**. Do not put the app on a public URL with them (see [Not ready for hosting](#not-ready-for-hosting-yet)).

### Useful commands
- `npm run seed`        reset the database to the dummy data: 26 employees in Engineering, HR, IT and Security (**deletes everything** in it first)
- `npm run seed:empty`  reset to only the 5 logins and the 5 staff behind them (with their Gmail and Slack accounts), no events and no new hires (use this before the manual test cases)
- `npm run dev`         restart automatically when you change a file
- `npm run test`        run all the Sprint 1 tests (every test file except `07-sprint2`)
- `npm run test:all`    run every automated test, Sprint 2 included (uses temporary databases, never your data)

### Settings (environment variables)
- `PORT`             the port to listen on (default `3000`)
- `DB_FILE`          where the database file lives (default `data/hub.db`). Point it at a temp file to test without touching your real data.
- `SESSION_SECRET`   the secret used to sign login sessions (for hosting, set this to a long private value)

## What each role can do
**HR** (Employees page)
- See all employees, search by name, filter by status (Pending, Active, On Leave, Exited).
- Add a new hire: full name, position, team, manager and date of joining. Position and team are free text, with suggestions; any Active employee can be chosen as the manager. Each field shows its own error if it is missing or wrong. After saving, a message says whether the person became Active or is still Pending (and which platform failed).
- Open an employee to see their details, the latest event with the result per platform (and the error message if one failed), and the Gmail and Slack accounts created for them.
- Edit an employee's position, team, manager and date of joining (the **Edit details** button on the employee page). The form uses the same checks as adding a hire, and after saving a message says which fields changed.
- Start or end an employee's leave (the **Start leave** / **End leave** button on the employee page).
- Record an exit with the last working day (the **Exit employee** button on the employee page). Their access is removed on that day.

**IT** (Dashboard, Event Log and Access)
- Failure notice: the dashboard lists failures that still need attention, each with a link to its event. It checks again every 30 seconds.
- Dashboard: total, successful, failed and pending events. Click a number to open the Event Log filtered to those events.
- Event Log: every event, newest first, filterable by status. Click a row (or Tab to it and press Enter) to see each platform's result and error message. A failed platform has a **Retry** button, which runs only that platform again.
- Access: block one tool for one employee, or allow it again.
- Switch a mock platform to fail on purpose (see [Testing failures](#testing-failures)).

**Security** (Audit Trail and Leavers)
- Search every event by employee name or ID, tool, event and date range, in any combination: who did what, when, to which tool, and the result.
- Export exactly the rows on the screen as a CSV file.
- Leavers: everyone who is leaving or has left, with each tool shown as Removed (and when) or Failed (and why). Problems are listed first.

**Manager** (My Team)
- See the people who report directly to them, with status, accounts and latest event. Nobody else is shown.

**Employee** (My Access)
- See their own accounts and whether each one is ready to use. They cannot see anyone else's.

Opening a page for another role shows "Access denied" with a link to your own home page. Times are stored in UTC and shown in each viewer's own time zone.

## Rules the app follows
- **New hire status:** a new employee is saved as **Pending** and becomes **Active as soon as all their accounts (Gmail and Slack) are created**, even if their joining date is in the future. If any platform fails, they stay Pending.
- **Event status:** *Pending* = no platform has processed the event yet (also used for event types that no platform handles yet). *Success* = every platform succeeded. *Failed* = at least one platform failed.
- **Leave:** only an Active employee can start leave, and only someone On Leave can end it. Their accounts are *Paused* during leave. If a platform fails, the employee's status still changes, but that platform's access stays as it was.
- **Exit:** only someone who is Active or On Leave can exit, and only once. The last working day cannot be before the date of joining. Access is removed on the last working day; the server checks when it starts and then every hour, using the server's own date. If that day is today or earlier, access is removed straight away. An exit cannot be changed or cancelled.
- **Access Removal Incomplete:** if removing any tool fails, the person is *not* shown as Exited. HR, IT and Security see the warning until a retry has removed every tool. The app works it out from the saved results, so nobody can clear it by hand. Meanwhile, ending leave or allowing a restricted tool is refused, so a leaver cannot get access back.
- **Retry:** runs only the failed platform. When every platform has succeeded, a new hire becomes Active and a leaver becomes Exited. An old failure cannot be retried after a newer change has replaced it (for example, pausing access after the person is back from leave). The audit trail keeps the first failure and every retry.
- **Restricted access:** a tool that IT has restricted stays *Restricted* until IT allows it again, even after leave ends.
- **Failure notice:** a failure disappears from the IT dashboard once the same change works for that person and platform (or, for a failed leave start, once the leave has ended), or once the person has left and that access is gone. Leavers who still have access are listed first.
- **Account names are unique:** if `sachini.rathnayake` is already used (by an active mock account or as any employee's work email), the next one is `sachini.rathnayake2`, then `3`, and so on. Gmail and Slack follow the same rule. Accents and special characters are removed from names.
- **No duplicate employees:** adding someone with the same full name, team and joining date as an existing employee is refused (409).
- **Input checks:** all text is trimmed and must not be empty; the date must be a real date in `YYYY-MM-DD` format; the manager must exist and must not have left (Exited).
- **Editing employees:** the full name cannot be changed (their accounts are named after it). Employees who have left (Exited) cannot be edited (409). An employee cannot be their own manager, and you cannot pick someone who already reports to them, directly or further down (400). The "no duplicate employees" rule also applies to edits. Editing only changes the employee record: no event is published, and a new team does **not** change their Slack channel yet (Sprint 2).
- **Slack channels** come from the team name: lowercase, spaces become hyphens, other special characters are removed ("Data Science" -> `#data-science`). Every new hire also joins `#general`.
- **Safe output:** every page escapes names and messages with `escapeHtml()` (in `public/app.js`) before showing them, so text like `<img src=x onerror=...>` is shown as text, never run.

## API
All endpoints need a logged-in session; the role needed is shown. Errors come back as JSON: `{ "error": "..." }`, or `{ "errors": { "field": "message" } }` for form errors.

| Method and path | Role | What it does |
|---|---|---|
| `POST /api/auth/login` | anyone | Log in with `{ email, password }` |
| `POST /api/auth/logout` | anyone | Log out |
| `GET /api/auth/me` | anyone | The logged-in user, or `null` |
| `GET /api/employees?search=&status=` | HR | Employee list |
| `GET /api/employees/managers` | HR | Active employees who can be chosen as a manager |
| `GET /api/employees/:id` | HR | One employee, their latest event and its per-platform results |
| `POST /api/employees` | HR | Add a new hire (400 for form errors, 409 for a duplicate) |
| `PUT /api/employees/:id` | HR | Edit `{ position, team, manager_id, date_of_joining }`; returns the fields that changed (400 for form errors or a manager loop, 404 unknown, 409 for Exited or a duplicate) |
| `POST /api/employees/:id/leave` | HR | `{ "action": "start" }` or `"end"` (409 if their status does not allow it) |
| `POST /api/employees/:id/exit` | HR | `{ "last_working_day": "2026-12-31" }` (400 for a wrong date, 409 if they cannot exit) |
| `GET /api/events?status=` | IT | Event log, newest first |
| `GET /api/events/:id` | IT | One event, its per-platform results, and which platforms can be retried |
| `POST /api/events/:id/retry` | IT | `{ "platform": "Slack" }` (409 if there is nothing to retry) |
| `GET /api/dashboard` | IT | Event totals by status |
| `GET /api/dashboard/alerts` | IT | Failures that still need attention |
| `GET /api/access` | IT | Every account and whether it can be used |
| `POST /api/access/:employeeId` | IT | `{ "platform": "Slack", "restricted": true }` (`false` = allow again) |
| `GET /api/audit?search=&platform=&type=&from=&to=&tz=` | Security | Audit trail rows; `tz` is the viewer's time difference from UTC in minutes |
| `GET /api/audit/export.csv` | Security | The same rows as a CSV file (same filters) |
| `GET /api/leavers` | Security | Everyone who is leaving or has left, and the result for each tool |
| `GET /api/team?search=&status=` | Manager | Their direct reports |
| `GET /api/my-access` | Employee | Their own accounts |
| `GET /api/mock/accounts` | HR, IT | Every account the mock platforms created |
| `GET /api/mock/settings` | IT | Which mock platforms are set to fail |
| `POST /api/mock/:platform/fail` | IT | Make a mock platform fail on purpose (400 for an unknown platform) |

## Testing failures
Log in as IT, then send `POST /api/mock/Slack/fail` with body `{"fail": true}` (use `false` to switch it off). Platform names: `Google Workspace`, `Slack`, `GitHub`, `Payroll`. The setting stays on until you switch it off or re-seed.

Then add a new hire as HR: they stay Pending, the event shows as Failed, and the Event Log shows Slack's error message. Switch the failure off and click **Retry** there to finish the hire. The same works for an exit.

## Folder guide
- `server.js`                        starts the web server, connects the routes, and answers unexpected errors with JSON
- `src/schema.sql`                   the database tables
- `src/db.js`                        opens the database file (`DB_FILE`, default `data/hub.db`)
- `src/seed.js`                      dummy data
- `src/middleware.js`                `requireRole()`: checks the user is logged in and has an allowed role
- `src/routes/`                      the API (auth, employees, events, dashboard, audit, access, team, my access, leavers, mock)
- `src/services/eventService.js`     publishes an event, runs the connectors, and retries a failed platform
- `src/services/exitService.js`       records exits, removes access on the last working day, and lists leavers
- `src/services/accessService.js`     lists accounts and whether they are Active, Paused, Restricted or Removed
- `src/dates.js`                     checks that a date is real, and gives today's date
- `src/connectors/mockPlatforms.js`  the fake Google Workspace and Slack, and the account name and Slack channel rules
- `public/`                          the web pages: `index.html` (login), `employees.html`, `employee.html` (one employee), `events.html`, `dashboard.html`, `access.html`, `audit.html`, `leavers.html`, `team.html`, `my-access.html`
- `public/app.js`                    helpers every page uses: `api()`, `escapeHtml()`, `badge()`, date formatting, the top bar and role check
- `public/style.css`                 all the styling; the colours are variables at the top, so the look can be changed in one place
- `public/img/surge-logo.png`        the Surge logo (swap in an SVG version for sharper display if you have one)

## Known limitations
### Sprint 2 features not built yet
- **No role-change events.** Accounts can be paused, restricted or removed, but not changed.
- **No GitHub or Payroll connectors.** They appear in `mock_settings` (so their failure switch can be set) but nothing calls them yet.
- **Editing does not update accounts.** Changing an employee's team does not move them to the new Slack channel (that needs the role-change event).

### Known issues (found in review, not fixed yet)
- A leaver's own Hub login is not switched off: they can still log in and see that their accounts are removed.
- The manager dropdown only lists Active employees, but the API also accepts Pending and On Leave employees as a manager.
- Name search treats `%` and `_` as wildcards (searching `%` matches everyone).
- Adding a hire is not all-or-nothing: if the server crashes halfway, an employee can exist without an event.
- The seeded dummy events have local-looking times stored as UTC, so they show 5½ hours later than intended in Sri Lanka. Events created in the app show the correct time.

### Not ready for hosting yet
Before putting this on a public URL:
- Change the test passwords, or anyone can log in as HR.
- Move the session secret out of `server.js` into an environment variable.
- Make the session cookie work behind HTTPS (`app.set('trust proxy', 1)` and a `secure` cookie).
- There is no limit on wrong password attempts, and the session ID is not renewed at login.
- Sessions are kept in memory, so restarting the server logs everyone out.
- The `/api/mock/*` test helpers are always switched on.
- The host must keep the `data/` folder (or `DB_FILE`) between restarts, and `npm run seed` must be run **once**, never on every deploy.

## TODO for the team
- Fix the known issues above
- Sprint 2: role/team/manager change events, GitHub and Payroll mocks, duplicate and out-of-order events
- Manual test cases for leave, audit trail, restricted access, My Team, My Access, exit, retry and Leavers (automated tests are in `tests/08-sprint1-part2.test.js` and `tests/09-access-removal.test.js`)
