const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { signToken, authenticate } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { dayNameToday } = require('../lib/time');
const { hashPwd, newPasswordProblem } = require('../lib/passwords');
const { tenantSlugFor } = require('./tenant');
const { passwordVersion, forgetUser } = require('../lib/authStatus');

// Hash dummy para igualar tiempos cuando el usuario no existe
const DUMMY = bcrypt.hashSync('dummy-password', 10);

const publicUser = (u, tenant) => ({
  id: u.id, name: u.name, dni: u.dni, email: u.email, role: u.role,
  tenantId: tenant.id, tenantName: tenant.name,
  campaignId: u.campaign_id, campaignName: u.campaign_name || null,
  supervisor: u.supervisor_name,
  mustChangePassword: !!u.must_change_password,
});

// El token lleva la marca de cambio pendiente: mientras esté, el servidor solo acepta el cambio de contraseña
// pv: marca del último cambio de contraseña; si cambia (cambio propio o blanqueo), el token deja de servir
const tokenFor = (u, tenantId) => signToken({
  id: u.id, tenantId, campaignId: u.campaign_id, role: u.role, dni: u.dni, name: u.name, pv: passwordVersion(u),
  ...(u.must_change_password ? { mustChangePassword: true } : {}),
});

const todayScheduleOf = async user => {
  if (user.role !== 'advisor') return null;
  const { rows: [s] } = await query(
    'SELECT start_time, end_time, is_off FROM weekly_schedules WHERE user_id=$1 AND day_name=$2',
    [user.id, dayNameToday()]);
  if (!s) return null;
  return s.is_off ? 'OFF' : { start: s.start_time?.slice(0, 5), end: s.end_time?.slice(0, 5) };
};

const userWithTenant = async id => (await query(
  `SELECT u.*, c.name AS campaign_name, t.name AS tenant_name FROM users u
   JOIN tenants t ON t.id = u.tenant_id
   LEFT JOIN campaigns c ON c.id = u.campaign_id
   WHERE u.id=$1 AND u.active=true AND t.active=true`, [id])).rows[0];

// El cliente sale del subdominio; en el dominio base, del tenantSlug enviado o el cliente original
router.post('/login', handle(async (req, res) => {
  const { dni, password } = req.body || {};
  const tenantSlug = tenantSlugFor(req, req.body?.tenantSlug);
  if (typeof dni !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'dni y password son requeridos' });
  }
  if (!tenantSlug) return res.status(400).json({ error: 'Este dominio es el panel de la plataforma: entrá por el de tu organización' });
  const { rows: [tenant] } = await query('SELECT id, name FROM tenants WHERE slug=$1 AND active=true', [tenantSlug]);
  const { rows: [user] } = tenant ? await query(
    `SELECT u.*, c.name AS campaign_name FROM users u
     LEFT JOIN campaigns c ON c.id = u.campaign_id
     WHERE u.tenant_id=$1 AND u.dni=$2 AND u.active=true`, [tenant.id, dni.trim()]) : { rows: [] };

  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY);
  if (!tenant || !user || !ok) return res.status(401).json({ error: 'Legajo o contraseña incorrectos' });

  const todaySchedule = await todayScheduleOf(user);
  const out = publicUser(user, tenant);
  if (todaySchedule && todaySchedule !== 'OFF') { out.startTime = todaySchedule.start; out.endTime = todaySchedule.end; }
  res.json({ token: tokenFor(user, tenant.id), user: out, todaySchedule });
}));

router.get('/me', authenticate, handle(async (req, res) => {
  const u = await userWithTenant(req.user.id);
  if (!u) return res.status(401).json({ error: 'Usuario no encontrado' });
  res.json(publicUser(u, { id: u.tenant_id, name: u.tenant_name }));
}, 'Error interno'));

// Cambio de contraseña del propio usuario (obligatorio en el primer ingreso). Devuelve un token nuevo, sin la marca.
// Los errores son 400, no 401: el frontend trata un 401 como sesión vencida.
router.post('/change-password', authenticate, handle(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'currentPassword y newPassword son requeridos' });
  }
  const u = await userWithTenant(req.user.id);
  if (!u) return res.status(401).json({ error: 'Usuario no encontrado' });
  if (!(await bcrypt.compare(currentPassword, u.password_hash))) {
    return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  }
  const problem = newPasswordProblem(newPassword, { dni: u.dni, current: currentPassword });
  if (problem) return res.status(400).json({ error: problem });

  const { rows: [{ password_changed_at }] } = await query(
    `UPDATE users SET password_hash=$1, must_change_password=false, password_changed_at=NOW()
     WHERE id=$2 RETURNING password_changed_at`, [await hashPwd(newPassword), u.id]);
  forgetUser(u.id); // los tokens anteriores (otras pestañas o dispositivos) dejan de servir
  Object.assign(u, { must_change_password: false, password_changed_at });
  res.json({ token: tokenFor(u, u.tenant_id), user: publicUser(u, { id: u.tenant_id, name: u.tenant_name }) });
}, 'Error al cambiar la contraseña'));

module.exports = router;
