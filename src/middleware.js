// Checks that the user is logged in and has an allowed role.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ error: 'Please log in' });
    if (roles.length && !roles.includes(req.session.user.role)) return res.status(403).json({ error: 'Access denied' });
    next();
  };
}
module.exports = { requireRole };
