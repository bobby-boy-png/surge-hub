# Surge Employee Lifecycle Hub (starter project)

Node.js + Express + SQLite, with plain HTML pages. The platforms (Google Workspace, Slack, ...) are mock versions.

## Run it
1. Install Node.js (version 20 or newer) from nodejs.org.
2. Open a terminal in this folder and run:
   - `npm install`      (downloads the libraries, once)
   - `npm run seed`     (creates the database and fills it with dummy data)
   - `npm start`        (starts the app)
3. Open http://localhost:3000 and log in.

## Test logins (password for all: Test@1234)
hr@surge.test, it@surge.test, security@surge.test, manager@surge.test, employee@surge.test

## Useful commands
- `npm run seed`        reset the database to the dummy data
- `npm run seed:empty`  reset to only the 5 logins (use this before the manual test cases)
- `npm run dev`         restart automatically when you change a file

## Folder guide
- `server.js`                        starts the web server and connects the routes
- `src/schema.sql`                   the database tables
- `src/db.js`                        opens the database file (data/hub.db)
- `src/seed.js`                      dummy data
- `src/routes/`                      the API (auth, employees, events, dashboard, mock)
- `src/services/eventService.js`     publishes an event and runs the connectors
- `src/connectors/mockPlatforms.js`  the fake Google Workspace and Slack
- `public/`                          the web pages (login, employees, employee details, event log, dashboard)
- `public/style.css`                 all the styling; the colours are variables at the top, so the look can be changed in one place
- `public/app.js`                    helpers every page uses: `api()`, `escapeHtml()`, `badge()`, date formatting, the top bar
- `public/img/surge-logo.png`        the Surge logo (swap in an SVG version for sharper display if you have one)

## Make a mock platform fail (for testing)
Log in as IT, then send POST /api/mock/Slack/fail with body {"fail": true} (use false to switch it off).
See the accounts the mocks created at GET /api/mock/accounts.

## Already working
Login with roles, employee list with search and status filter, add employee (validation, Hired event, Gmail and Slack mock accounts, Pending to Active), employee detail page (details, latest event per platform, accounts), event log with results per platform, dashboard totals that link to the filtered event log.

Times are stored in UTC and shown in each viewer's own time zone.

## Rules the app follows
- **New hire status:** a new employee is saved as **Pending** and becomes **Active as soon as all their accounts (Gmail and Slack) are created**, even if their joining date is in the future. If any platform fails, they stay Pending.
- **Event status:** *Pending* = no platform has processed the event yet (also used for event types that no platform handles yet). *Success* = every platform succeeded. *Failed* = at least one platform failed.
- **Account names are unique:** if `sachini.rathnayake` is already used (by an active mock account or as any employee's work email), the next one is `sachini.rathnayake2`, then `3`, and so on. Gmail and Slack follow the same rule.
- **No duplicate employees:** adding someone with the same full name, team and joining date as an existing employee is refused (409).
- **Slack channels** come from the team name: lowercase, spaces become hyphens, other special characters are removed ("Data Science" -> `#data-science`).

## Known limitations (Sprint 2)
- **No retry for a failed platform.** If Slack fails for a new hire, they stay Pending with only a Gmail account. Adding them again is blocked as a duplicate, so for now the only fix is in the database. `POST /api/events/:id/retry` will re-run only the failed platforms.
- **No exit or role-change events.** Only `Hired` is handled; accounts are never removed or changed.
- **No GitHub or Payroll connectors.** They appear in `mock_settings` (so their failure switch can be set) but nothing calls them yet.

## Rules the app follows
- **New hire status:** a new employee is saved as **Pending** and becomes **Active as soon as all their accounts (Gmail and Slack) are created**, even if their joining date is in the future. If any platform fails, they stay Pending.
- **Event status:** *Pending* = no platform has processed the event yet (also used for event types that no platform handles yet). *Success* = every platform succeeded. *Failed* = at least one platform failed.
- **Account names are unique:** if `sachini.rathnayake` is already used (by an active mock account or as any employee's work email), the next one is `sachini.rathnayake2`, then `3`, and so on. Gmail and Slack follow the same rule.
- **No duplicate employees:** adding someone with the same full name, team and joining date as an existing employee is refused (409).
- **Slack channels** come from the team name: lowercase, spaces become hyphens, other special characters are removed ("Data Science" -> `#data-science`).

## Known limitations (Sprint 2)
- **No retry for a failed platform.** If Slack fails for a new hire, they stay Pending with only a Gmail account. Adding them again is blocked as a duplicate, so for now the only fix is in the database. `POST /api/events/:id/retry` will re-run only the failed platforms.
- **No exit or role-change events.** Only `Hired` is handled; accounts are never removed or changed.
- **No GitHub or Payroll connectors.** They appear in `mock_settings` (so their failure switch can be set) but nothing calls them yet.

## TODO for the team
- Edit employee (PUT /api/employees/:id), with an "Edit" button on the employee detail page
- Sprint 2: exit, role and team changes, leave, GitHub and Payroll mocks, retry failed platform, duplicate and out-of-order events, audit trail and CSV export, manager/employee/security screens
- Automated tests (for example with Jest)
