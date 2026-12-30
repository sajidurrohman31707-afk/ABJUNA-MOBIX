const jwt = require('jsonwebtoken');

const COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'abjuna_session';

function requireAdmin(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ error: 'Server auth configuration missing' });
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!['superadmin', 'admin', 'staff'].includes(payload.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    req.admin = { id: payload.sub, email: payload.email, role: payload.role };
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.admin || !allowedRoles.includes(req.admin.role)) {
      return res.status(403).json({ error: 'Forbidden: role not permitted' });
    }
    next();
  };
}

module.exports = { requireAdmin, requireRole, COOKIE_NAME };
