const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');

router.post('/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Please fill in both fields' });
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Invalid email or password' });
  req.session.user = { id: user.id, email: user.email, role: user.role };
  res.json({ role: user.role });
});

router.post('/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
router.get('/me', (req, res) => res.json(req.session.user || null));

module.exports = router;
