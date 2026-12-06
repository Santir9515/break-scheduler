const jwt = require('jsonwebtoken');
const config = require('../config');

// Con la contraseña inicial pendiente de cambio, el token solo sirve para esto
const ALLOWED_BEFORE_CHANGE = ['/api/auth/me', '/api/auth/change-password'];

const authenticate = (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return res.status(401).json({ error: 'Token requerido' });
  try {
    req.user = jwt.verify(header.slice(7), config.jwtSecret); // { id, tenantId, campaignId, role, dni, name, mustChangePassword? }
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }
  if (req.user.mustChangePassword && !ALLOWED_BEFORE_CHANGE.includes(req.originalUrl.split('?')[0])) {
    return res.status(403).json({ error: 'Tenés que cambiar tu contraseña antes de continuar', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  next();
};

const supervisorOnly = (req, res, next) => {
  if (req.user?.role !== 'supervisor') {
    return res.status(403).json({ error: 'Solo supervisores pueden realizar esta acción' });
  }
  next();
};

const signToken = payload => jwt.sign(payload, config.jwtSecret, { expiresIn: '12h' });

module.exports = { authenticate, supervisorOnly, signToken };
