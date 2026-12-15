// Answers "which accounts does someone have, and can they use them right now?"
const db = require('../db');

// Every account, or only one employee's accounts. The status shown is:
//   Removed    = the account is gone
//   Restricted = IT has blocked it
//   Paused     = the employee is on leave
//   Active     = it can be used
function listAccounts(employeeId = null) {
  return db.prepare(`
    SELECT a.platform, a.identifier, a.channels, a.employee_id,
      CASE
        WHEN a.status = 'Removed' THEN 'Removed'
        WHEN EXISTS (SELECT 1 FROM access_holds h
          WHERE h.employee_id = a.employee_id AND h.platform = a.platform AND h.reason = 'Restricted') THEN 'Restricted'
        WHEN EXISTS (SELECT 1 FROM access_holds h
          WHERE h.employee_id = a.employee_id AND h.platform = a.platform AND h.reason = 'On Leave') THEN 'Paused'
        ELSE a.status
      END AS status
    FROM mock_accounts a
    WHERE ? IS NULL OR a.employee_id = ?
    ORDER BY a.id`).all(employeeId, employeeId);
}

// The employee record behind a login (users.employee_id), or undefined if there is none.
function employeeForUser(userId) {
  return db.prepare(`
    SELECT e.*, m.full_name AS manager
    FROM users u
    JOIN employees e ON e.id = u.employee_id
    LEFT JOIN employees m ON m.id = e.manager_id
    WHERE u.id = ?`).get(userId);
}

module.exports = { listAccounts, employeeForUser };
