const express = require('express');
const session = require('express-session');
const path = require('path');
require('./src/db');                                   // creates the tables on start

const app = express();
app.use(express.json());
app.use(session({ secret: 'change-me-for-real-use', resave: false, saveUninitialized: false }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/employees', require('./src/routes/employees'));
app.use('/api/events', require('./src/routes/events'));
app.use('/api/dashboard', require('./src/routes/dashboard'));
app.use('/api/mock', require('./src/routes/mock'));

const PORT = process.env.PORT || 3000;
if (require.main === module) app.listen(PORT, () => console.log(`Surge Hub running at http://localhost:${PORT}`));
module.exports = app;
