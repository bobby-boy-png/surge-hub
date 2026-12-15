const express = require('express');
const session = require('express-session');
const path = require('path');
require('./src/db');                                   // creates the tables on start
const { processDueExits } = require('./src/services/exitService');

const app = express();
app.use(express.json());
app.use(session({ secret: 'change-me-for-real-use', resave: false, saveUninitialized: false }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/employees', require('./src/routes/employees'));
app.use('/api/events', require('./src/routes/events'));
app.use('/api/dashboard', require('./src/routes/dashboard'));
app.use('/api/audit', require('./src/routes/audit'));
app.use('/api/access', require('./src/routes/access'));
app.use('/api/team', require('./src/routes/team'));
app.use('/api/my-access', require('./src/routes/myAccess'));
app.use('/api/leavers', require('./src/routes/leavers'));
app.use('/api/mock', require('./src/routes/mock'));

// Last safety net: any error that a route did not handle is answered with JSON, never an HTML error page.
// (Express knows this is the error handler because it takes 4 arguments.)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Surge Hub running at http://localhost:${PORT}`));
  // Remove access for people whose last working day has come: now, and then every hour
  processDueExits();
  setInterval(processDueExits, 60 * 60 * 1000);
}
module.exports = app;
