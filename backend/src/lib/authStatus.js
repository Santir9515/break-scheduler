// Estado vigente de quien hace cada pedido: usuario activo, organización activa y marca de contraseña.
// Se consulta en cada pedido autenticado con un caché corto; al cambiar algo (contraseña, baja,
// cliente desactivado) se borra la entrada y el corte es inmediato.
const { query } = require('../db');

const TTL_MS = 30_000;
const cache = new Map(); // userId → { status, at }

// Marca de contraseña que viaja en el token (0 = nunca cambió desde la migración 006)
const passwordVersion = row => row?.password_changed_at ? row.password_changed_at.getTime() : 0;

const statusOf = async userId => {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.status;
  const { rows: [r] } = await query(
    `SELECT u.active, u.password_changed_at, t.active AS tenant_active
     FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`, [userId]);
  const status = r ? { active: r.active, tenantActive: r.tenant_active, pv: passwordVersion(r) } : null;
  cache.set(userId, { status, at: Date.now() });
  return status;
};

// Motivo por el que el token ya no sirve, o null si está vigente
const tokenProblem = async user => {
  const s = await statusOf(user.id);
  if (!s || !s.active) return 'Usuario inactivo o inexistente';
  if (!s.tenantActive) return 'La organización está inactiva';
  if ((user.pv ?? 0) !== s.pv) return 'Tu contraseña cambió: volvé a entrar';
  return null;
};

const forgetUser = userId => cache.delete(userId);
const forgetAll = () => cache.clear(); // p. ej. al activar o desactivar un cliente entero

module.exports = { tokenProblem, passwordVersion, forgetUser, forgetAll };
