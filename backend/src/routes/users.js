const router = require('express').Router();
const config = require('../config');
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { MIN_PWD, SHORT_PWD, isShortPwd, hashPwd } = require('../lib/passwords');
const { forgetUser } = require('../lib/authStatus');

router.use(authenticate, supervisorOnly);

const toApi = r => ({ ...r, supervisor: r.supervisor_name });

router.get('/', handle(async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.dni, u.name, u.email, u.role, u.supervisor_name, u.active,
            c.name AS campaign_name, c.id AS campaign_id
     FROM users u LEFT JOIN campaigns c ON c.id = u.campaign_id
     WHERE u.tenant_id=$1 AND u.active=true
     ORDER BY u.role DESC, u.name ASC`, [req.user.tenantId]);
  res.json(rows.map(toApi));
}, 'Error al obtener usuarios'));

// Alta de asesor (reactiva uno dado de baja con el mismo legajo). Tiene que cambiar la contraseña al entrar.
router.post('/', handle(async (req, res) => {
  const { dni, name, email, password, supervisorName, campaignId } = req.body || {};
  if (!dni || !name || !password) return res.status(400).json({ error: 'dni, name y password son requeridos' });
  if (isShortPwd(password)) return res.status(400).json({ error: SHORT_PWD });
  const { rows: [u] } = await query(
    `INSERT INTO users (tenant_id, campaign_id, dni, name, email, password_hash, role, supervisor_name, must_change_password)
     VALUES ($1,$2,$3,$4,$5,$6,'advisor',$7,true)
     ON CONFLICT (tenant_id, dni) DO UPDATE SET active=true, name=EXCLUDED.name,
       email=EXCLUDED.email, password_hash=EXCLUDED.password_hash, supervisor_name=EXCLUDED.supervisor_name,
       must_change_password=true, password_changed_at=NOW()
       WHERE users.active = false AND users.role='advisor'
     RETURNING id, dni, name, email, role, supervisor_name, campaign_id`,
    [req.user.tenantId, campaignId || req.user.campaignId, String(dni).trim(), String(name).trim(),
     email || null, await hashPwd(password), supervisorName || null]);
  if (!u) return res.status(409).json({ error: 'Ese legajo ya existe' });
  res.status(201).json(toApi(u));
}, 'Error al crear usuario'));

router.put('/:id', handle(async (req, res) => {
  const { name, email, password, supervisorName, campaignId } = req.body || {};
  const sets = [], vals = [];
  const add = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (name !== undefined) add('name', name);
  if (email !== undefined) add('email', email || null);
  if (supervisorName !== undefined) add('supervisor_name', supervisorName || null);
  if (campaignId !== undefined) add('campaign_id', campaignId);
  if (password) {
    if (isShortPwd(password)) return res.status(400).json({ error: SHORT_PWD });
    add('password_hash', await hashPwd(password));
    if (req.params.id !== req.user.id) add('must_change_password', true); // contraseña blanqueada por el supervisor
    sets.push('password_changed_at = NOW()'); // corta las sesiones abiertas con la contraseña anterior
  }
  if (!sets.length) return res.status(400).json({ error: 'Nada que actualizar' });
  vals.push(req.params.id, req.user.tenantId);
  const { rows: [u] } = await query(
    `UPDATE users SET ${sets.join(', ')} WHERE id=$${vals.length - 1} AND tenant_id=$${vals.length}
     RETURNING id, dni, name, email, role, supervisor_name, active`, vals);
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  forgetUser(u.id);
  res.json(toApi(u));
}, 'Error al actualizar usuario'));

// Baja lógica: desactiva al usuario y cierra sus sesiones abiertas
router.delete('/:id', handle(async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'No podés eliminar tu propio usuario' });
  await withTx(async c => {
    const { rowCount } = await c.query(
      'UPDATE users SET active=false WHERE id=$1 AND tenant_id=$2', [req.params.id, req.user.tenantId]);
    if (rowCount) await c.query(
      'UPDATE sessions SET active=false, logout_time=NOW() WHERE user_id=$1 AND active=true', [req.params.id]);
  });
  forgetUser(req.params.id); // sus tokens abiertos dejan de servir
  res.json({ ok: true });
}, 'Error al eliminar usuario'));

// Carga masiva (Excel de jornadas). Contraseñas iguales se hashean una sola vez.
// Los asesores nuevos tienen que cambiar la contraseña inicial; a los existentes no se les toca la contraseña.
router.post('/bulk', handle(async (req, res) => {
  const { advisors } = req.body || {};
  if (!Array.isArray(advisors) || !advisors.length) return res.status(400).json({ error: 'advisors debe ser un array no vacío' });
  if (advisors.length > 5000) return res.status(400).json({ error: 'Máximo 5000 asesores por carga' });

  const cache = new Map();
  const hashFor = async pwd => {
    if (!cache.has(pwd)) cache.set(pwd, await hashPwd(pwd));
    return cache.get(pwd);
  };
  const byDni = new Map();
  for (const a of advisors) {
    const dni = String(a.dni || '').trim(), name = String(a.name || '').trim();
    if (!dni || !name) continue;
    const pwd = String(a.password || config.defaultAdvisorPassword || '');
    if (isShortPwd(pwd)) return res.status(400).json({ error: `Asesor ${dni}: falta contraseña (mín. ${MIN_PWD}) y no hay DEFAULT_ADVISOR_PASSWORD` });
    byDni.set(dni, { dni, name, email: a.email || null, sup: a.supervisorName || null, hash: await hashFor(pwd) });
  }
  const rows = [...byDni.values()];

  const out = await withTx(async c => (await c.query(
    `INSERT INTO users (tenant_id, campaign_id, dni, name, email, password_hash, role, supervisor_name, must_change_password)
     SELECT $1, $2, x.dni, x.name, x.email, x.hash, 'advisor', x.sup, true
     FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS x(dni, name, email, hash, sup)
     ON CONFLICT (tenant_id, dni) DO UPDATE SET
       name = EXCLUDED.name,
       email = COALESCE(EXCLUDED.email, users.email),
       supervisor_name = COALESCE(EXCLUDED.supervisor_name, users.supervisor_name),
       active = true
       WHERE users.role = 'advisor'
     RETURNING (xmax = 0) AS inserted`,
    [req.user.tenantId, req.user.campaignId, rows.map(r => r.dni), rows.map(r => r.name),
     rows.map(r => r.email), rows.map(r => r.hash), rows.map(r => r.sup)])).rows);
  const created = out.filter(r => r.inserted).length;
  res.json({ ok: true, created, updated: out.length - created, total: rows.length });
}, 'Error en carga masiva'));

module.exports = router;
