// Panel de la plataforma: alta, listado y activación de clientes (tenants)
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, withTx } = require('../db');
const config = require('../config');
const { signToken, authenticatePlatform } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { hashPwd, isShortPwd, SHORT_PWD } = require('../lib/passwords');
const { slugProblem, PLATFORM_LABEL } = require('../lib/tenantHost');
const { forgetTenant } = require('../lib/tenantStatus');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DUMMY = bcrypt.hashSync('dummy-password', 10);

// Dirección por la que entra cada cliente (el original, por el dominio base)
const urlOf = slug => `https://${slug === config.defaultTenantSlug ? '' : `${slug}.`}${config.baseDomain}`;

router.post('/login', handle(async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'username y password son requeridos' });
  }
  const { rows: [a] } = await query(
    'SELECT * FROM platform_admins WHERE username=$1 AND active=true', [username.trim().toLowerCase()]);
  const ok = await bcrypt.compare(password, a ? a.password_hash : DUMMY);
  if (!a || !ok) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  const admin = { id: a.id, username: a.username, name: a.name };
  res.json({ token: signToken({ ...admin, role: 'platform' }), admin });
}));

router.use(authenticatePlatform);

router.get('/me', (req, res) => res.json({ id: req.user.id, username: req.user.username, name: req.user.name }));

router.get('/tenants', handle(async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.name, t.slug, t.active, t.created_at,
       COUNT(u.id) FILTER (WHERE u.role='advisor' AND u.active) ::int AS advisors,
       COUNT(u.id) FILTER (WHERE u.role='supervisor' AND u.active) ::int AS supervisors,
       (SELECT COUNT(*) FROM sessions s WHERE s.tenant_id=t.id AND s.active) ::int AS active_sessions
     FROM tenants t LEFT JOIN users u ON u.tenant_id = t.id
     GROUP BY t.id ORDER BY t.created_at`);
  res.json(rows.map(t => ({ ...t, url: urlOf(t.slug), isDefault: t.slug === config.defaultTenantSlug })));
}, 'Error al listar clientes'));

// Alta: cliente + campaña "General" + su primer supervisor (que cambia la contraseña al entrar)
router.post('/tenants', handle(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const slug = String(b.slug || '').trim().toLowerCase();
  const adminDni = String(b.adminDni || '').trim();
  const adminName = String(b.adminName || '').trim() || 'Supervisor';
  const adminPassword = b.adminPassword;
  if (!name) return res.status(400).json({ error: 'El nombre del cliente es requerido' });
  const sp = slugProblem(slug);
  if (sp) return res.status(400).json({ error: sp });
  if (!adminDni) return res.status(400).json({ error: 'El legajo / DNI del supervisor es requerido' });
  if (typeof adminPassword !== 'string' || isShortPwd(adminPassword)) return res.status(400).json({ error: SHORT_PWD });

  const hash = await hashPwd(adminPassword);
  const t = await withTx(async c => {
    const { rows: [tn] } = await c.query(
      'INSERT INTO tenants(name, slug) VALUES($1,$2) ON CONFLICT (slug) DO NOTHING RETURNING id, name, slug, active, created_at',
      [name, slug]);
    if (!tn) return null;
    const { rows: [cp] } = await c.query(
      'INSERT INTO campaigns(tenant_id, name) VALUES($1,$2) RETURNING id', [tn.id, 'General']);
    await c.query(
      `INSERT INTO users(tenant_id, campaign_id, dni, name, password_hash, role, must_change_password)
       VALUES($1,$2,$3,$4,$5,'supervisor',true)`, [tn.id, cp.id, adminDni, adminName, hash]);
    return tn;
  });
  if (!t) return res.status(409).json({ error: `Ya existe un cliente con el identificador "${slug}"` });
  console.log(`[plataforma] ${req.user.username} dio de alta el cliente "${slug}"`);
  res.status(201).json({ ...t, url: urlOf(t.slug), supervisorDni: adminDni });
}, 'Error al crear el cliente'));

// Activar / desactivar. Un cliente inactivo no puede entrar ni obtener certificado para su subdominio.
router.patch('/tenants/:id', handle(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Cliente no encontrado' });
  const { active, name } = req.body || {};
  if (active !== undefined && typeof active !== 'boolean') return res.status(400).json({ error: 'active debe ser true o false' });
  if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'El nombre no puede quedar vacío' });
  const { rows: [t] } = await query(
    `UPDATE tenants SET active=COALESCE($2, active), name=COALESCE($3, name)
     WHERE id=$1 RETURNING id, name, slug, active, created_at`,
    [req.params.id, active ?? null, name === undefined ? null : String(name).trim()]);
  if (!t) return res.status(404).json({ error: 'Cliente no encontrado' });
  forgetTenant(t.id);
  if (active === false) {
    // Cierra las sesiones de trabajo abiertas: sin cliente activo no tiene sentido seguir asignando breaks
    await query('UPDATE sessions SET active=false, logout_time=NOW() WHERE tenant_id=$1 AND active', [t.id]);
  }
  console.log(`[plataforma] ${req.user.username} ${active === false ? 'desactivó' : 'actualizó'} el cliente "${t.slug}"`);
  res.json({ ...t, url: urlOf(t.slug) });
}, 'Error al actualizar el cliente'));

module.exports = { router, PLATFORM_LABEL };
