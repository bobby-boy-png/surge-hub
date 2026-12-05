# Surge Employee Lifecycle Hub

HR adds a new hire once, and the Hub sets them up everywhere else: it publishes a **Hired** event, creates their Gmail (Google Workspace) and Slack accounts, and records what each platform did. IT watches those events and sees any failures.

Built with Node.js, Express and SQLite, with plain HTML/CSS/JS pages (no framework, no build step). The platforms are **mock versions**: nothing real is created in Google or Slack.

Status: **Sprint 1 done.** Only the `Hired` event exists so far; see [Known limitations](#known-limitations) and the [TODO](#todo-for-the-team).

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
| manager@surge.test, employee@surge.test, security@surge.test | Manager, Employee, Security | A welcome page (their screens are Sprint 2) |

These are **test accounts with a published password**. Do not put the app on a public URL with them (see [Not ready for hosting](#not-ready-for-hosting-yet)).

### Useful commands
- `npm run seed`        reset the database to the dummy data (**deletes everything** in it first)
- `npm run seed:empty`  reset to only the 5 logins and the 5 staff behind them (with their Gmail and Slack accounts), no events and no new hires (use this before the manual test cases)
- `npm run dev`         restart automatically when you change a file

### Settings (environment variables)
- `PORT`     the port to listen on (default `3000`)
- `DB_FILE`  where the database file lives (default `data/hub.db`). Point it at a temp file to test without touching your real data.

## What each role can do
**HR** (Employees page)
- See all employees, search by name, filter by status (Pending, Active, On Leave, Exited).
- Add a new hire: full name, position, team, manager and date of joining. Position and team are free text, with suggestions; any Active employee can be chosen as the manager. Each field shows its own error if it is missing or wrong. After saving, a message says whether the person became Active or is still Pending (and which platform failed).
- Open an employee to see their details, the latest event with the result per platform (and the error message if one failed), and the Gmail and Slack accounts created for them.
- Edit an employee's position, team, manager and date of joining (the **Edit** button on the employee page). The form uses the same checks as adding a hire, and after saving a message says which fields changed.

**IT** (Dashboard and Event Log)
- Dashboard: total, successful, failed and pending events. Click a number to open the Event Log filtered to those events.
- Event Log: every event, newest first, filterable by status. Click a row (or Tab to it and press Enter) to see each platform's result and error message.
- Switch a mock platform to fail on purpose (see [Testing failures](#testing-failures)).

**Manager, Employee, Security:** can log in, but only see a welcome page for now.

Opening a page for another role shows "Access denied" with a link to your own home page. Times are stored in UTC and shown in each viewer's own time zone.

## Rules the app follows
- **New hire status:** a new employee is saved as **Pending** and becomes **Active as soon as all their accounts (Gmail and Slack) are created**, even if their joining date is in the future. If any platform fails, they stay Pending.
- **Event status:** *Pending* = no platform has processed the event yet (also used for event types that no platform handles yet). *Success* = every platform succeeded. *Failed* = at least one platform failed.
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
| `GET /api/events?status=` | IT | Event log, newest first |
| `GET /api/events/:id` | IT | One event and its per-platform results |
| `GET /api/dashboard` | IT | Event totals by status |
| `GET /api/mock/accounts` | HR, IT | Every account the mock platforms created |
| `GET /api/mock/settings` | IT | Which mock platforms are set to fail |
| `POST /api/mock/:platform/fail` | IT | Make a mock platform fail on purpose (400 for an unknown platform) |

## Testing failures
Log in as IT, then send `POST /api/mock/Slack/fail` with body `{"fail": true}` (use `false` to switch it off). Platform names: `Google Workspace`, `Slack`, `GitHub`, `Payroll`. The setting stays on until you switch it off or re-seed.

Then add a new hire as HR: they stay Pending, the event shows as Failed, and the Event Log shows Slack's error message.

## Folder guide
- `server.js`                        starts the web server, connects the routes, and answers unexpected errors with JSON
- `src/schema.sql`                   the database tables
- `src/db.js`                        opens the database file (`DB_FILE`, default `data/hub.db`)
- `src/seed.js`                      dummy data
- `src/middleware.js`                `requireRole()`: checks the user is logged in and has an allowed role
- `src/routes/`                      the API (auth, employees, events, dashboard, mock)
- `src/services/eventService.js`     publishes an event and runs the connectors
- `src/connectors/mockPlatforms.js`  the fake Google Workspace and Slack, and the account name and Slack channel rules
- `public/`                          the web pages: `index.html` (login), `employees.html`, `employee.html` (one employee), `events.html`, `dashboard.html`, `placeholder.html` (other roles)
- `public/app.js`                    helpers every page uses: `api()`, `escapeHtml()`, `badge()`, date formatting, the top bar and role check
- `public/style.css`                 all the styling; the colours are variables at the top, so the look can be changed in one place
- `public/img/surge-logo.png`        the Surge logo (swap in an SVG version for sharper display if you have one)

## Known limitations
### Sprint 2 features not built yet
- **No retry for a failed platform.** If Slack fails for a new hire, they stay Pending with only a Gmail account. Adding them again is blocked as a duplicate, so for now the only fix is in the database. `POST /api/events/:id/retry` will re-run only the failed platforms.
- **No exit or role-change events.** Only `Hired` is handled; accounts are never removed or changed.
- **No GitHub or Payroll connectors.** They appear in `mock_settings` (so their failure switch can be set) but nothing calls them yet.
- **Editing does not update accounts.** Changing an employee's team does not move them to the new Slack channel (that needs the role-change event).

### Known issues (found in review, not fixed yet)
- A request without a JSON body to `POST /api/auth/login` or `POST /api/mock/:platform/fail` returns a 500 error instead of a 400.
- An unknown `/api/...` address returns an HTML "not found" page instead of JSON.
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
- Sprint 2: exit, role and team changes, leave, GitHub and Payroll mocks, retry failed platform, duplicate and out-of-order events, audit trail and CSV export, manager/employee/security screens
- Automated tests (for example with Jest)
