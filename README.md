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
- `public/`                          the web pages (login, employees, event log, dashboard)

## Make a mock platform fail (for testing)
Log in as IT, then send POST /api/mock/Slack/fail with body {"fail": true} (use false to switch it off).
See the accounts the mocks created at GET /api/mock/accounts.

## Already working
Login with roles, employee list with search and status filter, add employee (validation, Hired event, Gmail and Slack mock accounts, Pending to Active), event log with results per platform, dashboard totals.

## TODO for the team
- Edit employee (PUT /api/employees/:id) and an employee page in the browser (the API for the page already exists)
- Sprint 2: exit, role and team changes, leave, GitHub and Payroll mocks, retry failed platform, duplicate and out-of-order events, audit trail and CSV export, manager/employee/security screens
- Automated tests (for example with Jest)
