const jwt = require('jsonwebtoken');
const config = require('../config');

const authenticate = (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return res.status(401).json({ error: 'Token requerido' });
  try {
    req.user = jwt.verify(header.slice(7), config.jwtSecret); // { id, tenantId, campaignId, role, dni, name }
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado' });
  }
};

const supervisorOnly = (req, res, next) => {
  if (req.user?.role !== 'supervisor') {
    return res.status(403).json({ error: 'Solo supervisores pueden realizar esta acción' });
  }
  next();
};

const signToken = payload => jwt.sign(payload, config.jwtSecret, { expiresIn: '12h' });

module.exports = { authenticate, supervisorOnly, signToken };
