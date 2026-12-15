-- Surge Employee Lifecycle Hub: database schema (SQLite)
-- Run automatically by src/db.js. Safe to run many times.

PRAGMA foreign_keys = ON;

-- Login accounts for the five roles: hr, it, security, manager, employee
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('hr','it','security','manager','employee')),
  employee_id   INTEGER REFERENCES employees(id)
);

-- The single source of truth for each employee (maintained by HR)
CREATE TABLE IF NOT EXISTS employees (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name       TEXT NOT NULL,
  position        TEXT NOT NULL,
  team            TEXT NOT NULL,
  manager_id      INTEGER REFERENCES employees(id),
  date_of_joining TEXT NOT NULL,                 -- YYYY-MM-DD
  status          TEXT NOT NULL DEFAULT 'Pending'
                  CHECK (status IN ('Pending','Active','On Leave','Exited')),
  work_email      TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per change (Hired, Role changed, Exited, ...)
CREATE TABLE IF NOT EXISTS events (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  event_uid      TEXT NOT NULL UNIQUE,           -- unique ID, so duplicates can be ignored
  type           TEXT NOT NULL,                  -- 'Hired', 'Role changed', 'Exited', ...
  employee_id    INTEGER NOT NULL REFERENCES employees(id),
  payload        TEXT,                           -- JSON text with extra details
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  overall_status TEXT NOT NULL DEFAULT 'Pending' CHECK (overall_status IN ('Success','Failed','Pending'))
);

-- The result of each platform for each event
CREATE TABLE IF NOT EXISTS platform_results (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id     INTEGER NOT NULL REFERENCES events(id),
  platform     TEXT NOT NULL CHECK (platform IN ('Google Workspace','Slack','GitHub','Payroll')),
  status       TEXT NOT NULL CHECK (status IN ('Success','Failed','Pending')),
  message      TEXT,                              -- error message if Failed
  processed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (event_id, platform)
);

-- Every time IT retried a failed platform. platform_results only keeps the newest result,
-- so this table remembers the failure that was retried (the audit trail shows both).
CREATE TABLE IF NOT EXISTS retries (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id       INTEGER NOT NULL REFERENCES events(id),
  platform       TEXT NOT NULL,
  failed_message TEXT,                            -- the error before this retry
  failed_at      TEXT NOT NULL,                   -- when that error happened
  status         TEXT NOT NULL CHECK (status IN ('Success','Failed')),
  message        TEXT,                            -- the new error, if it failed again
  done_by        INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Accounts that the MOCK platforms have created (lets testers check results)
CREATE TABLE IF NOT EXISTS mock_accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  platform    TEXT NOT NULL,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  identifier  TEXT NOT NULL,                      -- Gmail address, Slack handle, ...
  channels    TEXT,                               -- Slack channels, comma separated
  status      TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Removed')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Accounts that exist but cannot be used right now.
-- 'On Leave' = paused while the employee is on leave. 'Restricted' = blocked by IT.
-- Both can be true at once, so coming back from leave never removes a restriction.
CREATE TABLE IF NOT EXISTS access_holds (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  platform    TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('On Leave','Restricted')),
  PRIMARY KEY (employee_id, platform, reason)
);

-- Failure switch for each mock platform (used to test failures and retry)
CREATE TABLE IF NOT EXISTS mock_settings (
  platform TEXT PRIMARY KEY,
  fail_on  INTEGER NOT NULL DEFAULT 0              -- 1 = this platform fails on purpose
);
INSERT OR IGNORE INTO mock_settings (platform, fail_on) VALUES
  ('Google Workspace',0),('Slack',0),('GitHub',0),('Payroll',0);
