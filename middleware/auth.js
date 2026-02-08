function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.redirect('/login');
}

function requireGuest(req, res, next) {
  if (req.session && req.session.userId) return res.redirect('/');
  return next();
}

module.exports = { requireAuth, requireGuest };

