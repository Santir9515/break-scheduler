// Panel de la plataforma: clientes (tenants) y administradores de la plataforma
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query, withTx } = require('../db');
const config = require('../config');
const { signToken, authenticatePlatform } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { hashPwd, isShortPwd, SHORT_PWD, PLATFORM_MIN_PWD, shortMsg, newPasswordProblem } = require('../lib/passwords');
const { slugProblem, PLATFORM_LABEL } = require('../lib/tenantHost');
const { forgetAll } = require('../lib/authStatus');
const { parseLogo, logoUrlOf } = require('../lib/images');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DUMMY = bcrypt.hashSync('dummy-password', 10);
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,49}$/;
// Mientras tenga que cambiar la contraseña, solo puede hacer esto
const ALLOWED_BEFORE_CHANGE = ['/me', '/change-password'];

const publicAdmin = a => ({ id: a.id, username: a.username, name: a.name, mustChangePassword: !!a.must_change_password });
// pv: marca del último cambio de contraseña; si no coincide con la base, el token es anterior al cambio
const passwordVersion = a => a.password_changed_at.getTime();
const tokenFor = a => signToken({ id: a.id, username: a.username, name: a.name, role: 'platform', pv: passwordVersion(a) });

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
  res.json({ token: tokenFor(a), admin: publicAdmin(a) });
}));

// Estado actual del administrador en la base (no en el token): una baja, un blanqueo o un cambio de
// contraseña desde otro lado cortan enseguida los tokens viejos.
const loadAdmin = handle(async (req, res, next) => {
  const { rows: [a] } = await query('SELECT * FROM platform_admins WHERE id=$1 AND active=true', [req.user.id]);
  if (!a) return res.status(401).json({ error: 'Usuario inactivo o inexistente' });
  if (req.user.pv !== passwordVersion(a)) {
    return res.status(401).json({ error: 'La contraseña cambió: volvé a entrar' });
  }
  if (a.must_change_password && !ALLOWED_BEFORE_CHANGE.includes(req.path)) {
    return res.status(403).json({ error: 'Tenés que cambiar tu contraseña antes de continuar', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  req.admin = a;
  next();
}, 'Error al verificar el usuario');

router.use(authenticatePlatform, loadAdmin);

router.get('/me', (req, res) => res.json(publicAdmin(req.admin)));

// Cambio de la propia contraseña: devuelve un token nuevo (los anteriores dejan de servir)
router.post('/change-password', handle(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'currentPassword y newPassword son requeridos' });
  }
  const a = req.admin;
  if (!(await bcrypt.compare(currentPassword, a.password_hash))) {
    return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  }
  const problem = newPasswordProblem(newPassword, {
    dni: a.username, current: currentPassword, min: PLATFORM_MIN_PWD, idLabel: 'tu nombre de usuario' });
  if (problem) return res.status(400).json({ error: problem });
  const { rows: [u] } = await query(
    `UPDATE platform_admins SET password_hash=$1, must_change_password=false, password_changed_at=NOW()
     WHERE id=$2 RETURNING *`, [await hashPwd(newPassword), a.id]);
  console.log(`[plataforma] ${a.username} cambió su contraseña`);
  res.json({ token: tokenFor(u), admin: publicAdmin(u) });
}, 'Error al cambiar la contraseña'));

// ── Administradores de la plataforma ──
router.get('/admins', handle(async (req, res) => {
  const { rows } = await query(
    'SELECT id, username, name, active, must_change_password, created_at FROM platform_admins ORDER BY created_at');
  res.json(rows.map(a => ({ ...publicAdmin(a), active: a.active, createdAt: a.created_at, isMe: a.id === req.admin.id })));
}, 'Error al listar administradores'));

// Alta: entra con la contraseña inicial y la cambia en su primer ingreso
router.post('/admins', handle(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim();
  const { password } = req.body || {};
  if (!USERNAME_RE.test(username)) {
    return res.status(400).json({ error: 'El usuario debe tener entre 3 y 50 caracteres: minúsculas, números, punto, guion o guion bajo' });
  }
  if (!name) return res.status(400).json({ error: 'El nombre es requerido' });
  if (typeof password !== 'string' || password.length < PLATFORM_MIN_PWD) return res.status(400).json({ error: shortMsg(PLATFORM_MIN_PWD) });
  const { rows: [a] } = await query(
    `INSERT INTO platform_admins(username, name, password_hash, must_change_password) VALUES($1,$2,$3,true)
     ON CONFLICT (username) DO NOTHING RETURNING *`, [username, name, await hashPwd(password)]);
  if (!a) return res.status(409).json({ error: `Ya existe el usuario "${username}"` });
  console.log(`[plataforma] ${req.admin.username} dio de alta al administrador "${username}"`);
  res.status(201).json({ ...publicAdmin(a), active: a.active, createdAt: a.created_at, isMe: false });
}, 'Error al crear el administrador'));

// Activar / desactivar o blanquear la contraseña de OTRO administrador (la propia, con /change-password).
// Como nadie puede desactivarse a sí mismo, siempre queda al menos uno activo.
router.patch('/admins/:id', handle(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Administrador no encontrado' });
  if (req.params.id === req.admin.id) {
    return res.status(400).json({ error: 'Tu propia cuenta no se edita acá: usá "Mi contraseña"' });
  }
  const { active, password } = req.body || {};
  if (active !== undefined && typeof active !== 'boolean') return res.status(400).json({ error: 'active debe ser true o false' });
  if (password !== undefined && (typeof password !== 'string' || password.length < PLATFORM_MIN_PWD)) {
    return res.status(400).json({ error: shortMsg(PLATFORM_MIN_PWD) });
  }
  if (active === undefined && password === undefined) return res.status(400).json({ error: 'Nada para cambiar' });
  const hash = password !== undefined ? await hashPwd(password) : null;
  const { rows: [a] } = await query(
    `UPDATE platform_admins SET active=COALESCE($2, active),
       password_hash=COALESCE($3, password_hash),
       must_change_password = must_change_password OR $3 IS NOT NULL,
       password_changed_at = CASE WHEN $3 IS NULL THEN password_changed_at ELSE NOW() END
     WHERE id=$1 RETURNING *`, [req.params.id, active ?? null, hash]);
  if (!a) return res.status(404).json({ error: 'Administrador no encontrado' });
  const what = [active === false && 'desactivó', active === true && 'activó', hash && 'blanqueó la contraseña de'].filter(Boolean).join(' y ');
  console.log(`[plataforma] ${req.admin.username} ${what} "${a.username}"`);
  res.json({ ...publicAdmin(a), active: a.active, createdAt: a.created_at, isMe: false });
}, 'Error al actualizar el administrador'));

// ── Clientes ──

router.get('/tenants', handle(async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.name, t.slug, t.active, t.created_at, t.logo_updated_at,
       COUNT(u.id) FILTER (WHERE u.role='advisor' AND u.active) ::int AS advisors,
       COUNT(u.id) FILTER (WHERE u.role='supervisor' AND u.active) ::int AS supervisors,
       (SELECT COUNT(*) FROM sessions s WHERE s.tenant_id=t.id AND s.active) ::int AS active_sessions
     FROM tenants t LEFT JOIN users u ON u.tenant_id = t.id
     GROUP BY t.id ORDER BY t.created_at`);
  res.json(rows.map(({ logo_updated_at, ...t }) => ({
    ...t, url: urlOf(t.slug), isDefault: t.slug === config.defaultTenantSlug, logoUrl: logoUrlOf({ ...t, logo_updated_at }),
  })));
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
  forgetAll(); // los usuarios de ese cliente se vuelven a verificar contra la base
  if (active === false) {
    // Cierra las sesiones de trabajo abiertas: sin cliente activo no tiene sentido seguir asignando breaks
    await query('UPDATE sessions SET active=false, logout_time=NOW() WHERE tenant_id=$1 AND active', [t.id]);
  }
  console.log(`[plataforma] ${req.user.username} ${active === false ? 'desactivó' : 'actualizó'} el cliente "${t.slug}"`);
  res.json({ ...t, url: urlOf(t.slug) });
}, 'Error al actualizar el cliente'));

// Borrado definitivo de un cliente y TODOS sus datos (usuarios, jornadas, requerido, sesiones, breaks):
// las tablas cuelgan de tenants con ON DELETE CASCADE. No se puede deshacer, por eso exige:
// que no sea el cliente original, que esté desactivado y que se confirme escribiendo su identificador.
router.delete('/tenants/:id', handle(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Cliente no encontrado' });
  const confirmSlug = String(req.body?.confirmSlug || '').trim().toLowerCase();
  const out = await withTx(async c => {
    const { rows: [t] } = await c.query('SELECT id, name, slug, active FROM tenants WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!t) return { status: 404, error: 'Cliente no encontrado' };
    if (t.slug === config.defaultTenantSlug) return { status: 400, error: 'El cliente original (el del dominio base) no se puede borrar' };
    if (t.active) return { status: 400, error: 'Primero desactivá el cliente; después se puede borrar' };
    if (confirmSlug !== t.slug) return { status: 400, error: `Para confirmar, escribí el identificador del cliente ("${t.slug}")` };
    const { rows: [n] } = await c.query(
      `SELECT (SELECT COUNT(*) FROM users WHERE tenant_id=$1)::int AS users,
              (SELECT COUNT(*) FROM sessions WHERE tenant_id=$1)::int AS sessions`, [t.id]);
    await c.query('DELETE FROM tenants WHERE id=$1', [t.id]);
    return { t, n };
  });
  if (out.error) return res.status(out.status).json({ error: out.error });
  forgetAll();
  console.log(`[plataforma] ${req.user.username} BORRÓ el cliente "${out.t.slug}" (${out.n.users} usuarios, ${out.n.sessions} sesiones)`);
  res.json({ ok: true, deleted: { slug: out.t.slug, name: out.t.name, ...out.n } });
}, 'Error al borrar el cliente'));

// Logo del cliente: { dataUrl } con una imagen PNG, JPEG o WebP de hasta 500 KB
router.put('/tenants/:id/logo', handle(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Cliente no encontrado' });
  const logo = parseLogo(req.body?.dataUrl);
  if (logo.error) return res.status(400).json({ error: logo.error });
  const { rows: [t] } = await query(
    `UPDATE tenants SET logo=$2, logo_type=$3, logo_updated_at=NOW() WHERE id=$1
     RETURNING id, slug, logo_updated_at`, [req.params.id, logo.buf, logo.type]);
  if (!t) return res.status(404).json({ error: 'Cliente no encontrado' });
  console.log(`[plataforma] ${req.user.username} cambió el logo de "${t.slug}"`);
  res.json({ logoUrl: logoUrlOf(t) });
}, 'Error al guardar el logo'));

router.delete('/tenants/:id/logo', handle(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Cliente no encontrado' });
  const { rows: [t] } = await query(
    'UPDATE tenants SET logo=NULL, logo_type=NULL, logo_updated_at=NULL WHERE id=$1 RETURNING slug', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Cliente no encontrado' });
  console.log(`[plataforma] ${req.user.username} quitó el logo de "${t.slug}"`);
  res.json({ logoUrl: null });
}, 'Error al quitar el logo'));

module.exports = { router, PLATFORM_LABEL };
