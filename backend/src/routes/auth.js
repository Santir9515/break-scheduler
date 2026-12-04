const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { signToken, authenticate } = require('../middleware/auth');
const { dayNameToday } = require('../lib/time');

// Hash dummy para igualar tiempos cuando el usuario no existe
const DUMMY = bcrypt.hashSync('dummy-password', 10);

const publicUser = (u, tenant) => ({
  id: u.id, name: u.name, dni: u.dni, email: u.email, role: u.role,
  tenantId: tenant.id, tenantName: tenant.name,
  campaignId: u.campaign_id, campaignName: u.campaign_name || null,
  supervisor: u.supervisor_name,
});

const todayScheduleOf = async user => {
  if (user.role !== 'advisor') return null;
  const { rows: [s] } = await query(
    'SELECT start_time, end_time, is_off FROM weekly_schedules WHERE user_id=$1 AND day_name=$2',
    [user.id, dayNameToday()]);
  if (!s) return null;
  return s.is_off ? 'OFF' : { start: s.start_time?.slice(0, 5), end: s.end_time?.slice(0, 5) };
};

router.post('/login', async (req, res) => {
  try {
    const { dni, password, tenantSlug } = req.body || {};
    if (typeof dni !== 'string' || typeof password !== 'string' || typeof tenantSlug !== 'string') {
      return res.status(400).json({ error: 'dni, password y tenantSlug son requeridos' });
    }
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

    const token = signToken({
      id: user.id, tenantId: tenant.id, campaignId: user.campaign_id,
      role: user.role, dni: user.dni, name: user.name,
    });
    res.json({ token, user: out, todaySchedule });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

router.get('/me', authenticate, async (req, res) => {
  try {
    const { rows: [u] } = await query(
      `SELECT u.*, c.name AS campaign_name, t.name AS tenant_name FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       LEFT JOIN campaigns c ON c.id = u.campaign_id
       WHERE u.id=$1 AND u.active=true`, [req.user.id]);
    if (!u) return res.status(401).json({ error: 'Usuario no encontrado' });
    res.json(publicUser(u, { id: u.tenant_id, name: u.tenant_name }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

module.exports = router;
