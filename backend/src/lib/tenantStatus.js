// ¿El cliente sigue activo? Se consulta en cada pedido autenticado, con un caché corto
// para no ir a la base cada vez. Al desactivar un cliente se borra su entrada y el corte es inmediato.
const { query } = require('../db');

const TTL_MS = 30_000;
const cache = new Map(); // tenantId → { active, at }

const isTenantActive = async tenantId => {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.active;
  const { rows: [t] } = await query('SELECT active FROM tenants WHERE id=$1', [tenantId]);
  const active = !!t?.active;
  cache.set(tenantId, { active, at: Date.now() });
  return active;
};

const forgetTenant = tenantId => cache.delete(tenantId);

module.exports = { isTenantActive, forgetTenant };
