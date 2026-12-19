const express = require('express');
const session = require('express-session');
const path = require('path');

// Open the database and create the tables before the app starts.
require('./src/db');
const { processDueExits } = require('./src/services/exitService');

const app = express();
app.use(express.json());

// Store login information in a session cookie.
app.use(session({
  secret: process.env.SESSION_SECRET || 'change-me-for-real-use',
  resave: false,
  saveUninitialized: false,
}));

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

// API addresses that do not match a route should return JSON.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API address not found' });
});

// The final error handler. It sends JSON instead of an HTML error page.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON' });
  }

  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

const PORT = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Surge Hub running at http://localhost:${PORT}`);
  });

  // Remove access for people whose last working day has arrived.
  processDueExits();
  setInterval(processDueExits, 60 * 60 * 1000);
}

module.exports = app;
