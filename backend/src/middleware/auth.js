const jwt = require('jsonwebtoken');
const config = require('../config');

// Con la contraseña inicial pendiente de cambio, el token solo sirve para esto
const ALLOWED_BEFORE_CHANGE = ['/api/auth/me', '/api/auth/change-password'];

// Verificación contra la base de que el token sigue vigente (usuario y cliente activos, contraseña sin
// cambios): devuelve el motivo del rechazo o null. index.js la conecta; en pruebas, siempre vigente.
let tokenProblem = async () => null;
const setTokenCheck = fn => { tokenProblem = fn; };

const verify = header => {
  if (!header || !header.startsWith('Bearer ')) return null;
  try { return jwt.verify(header.slice(7), config.jwtSecret); } catch { return undefined; }
};

// Usuarios de un cliente: { id, tenantId, campaignId, role, dni, name, mustChangePassword? }
const authenticate = (req, res, next) => {
  const user = verify(req.headers.authorization);
  if (user === null) return res.status(401).json({ error: 'Token requerido' });
  if (!user || !user.tenantId || user.role === 'platform') return res.status(401).json({ error: 'Token inválido o expirado' });
  req.user = user;
  if (user.mustChangePassword && !ALLOWED_BEFORE_CHANGE.includes(req.originalUrl.split('?')[0])) {
    return res.status(403).json({ error: 'Tenés que cambiar tu contraseña antes de continuar', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  // 401 hace que el frontend cierre la sesión: una baja, un blanqueo o un cliente desactivado cortan enseguida
  Promise.resolve(tokenProblem(user))
    .then(problem => problem ? res.status(401).json({ error: problem }) : next())
    .catch(next);
};

// Administradores de la plataforma (panel de clientes): { id, username, name, role: 'platform' }
const authenticatePlatform = (req, res, next) => {
  const user = verify(req.headers.authorization);
  if (!user || user.role !== 'platform') return res.status(401).json({ error: 'Token inválido o expirado' });
  req.user = user;
  next();
};

const supervisorOnly = (req, res, next) => {
  if (req.user?.role !== 'supervisor') {
    return res.status(403).json({ error: 'Solo supervisores pueden realizar esta acción' });
  }
  next();
};

const signToken = payload => jwt.sign(payload, config.jwtSecret, { expiresIn: '12h' });

module.exports = { authenticate, authenticatePlatform, supervisorOnly, signToken, setTokenCheck, verify };
