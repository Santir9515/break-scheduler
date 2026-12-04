const router = require('express').Router();
const bcrypt = require('bcryptjs');
const config = require('../config');
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');

router.use(authenticate, supervisorOnly);

const MIN_PWD = 6;
const hashPwd = pwd => bcrypt.hash(pwd, config.bcryptCost);
const toApi = r => ({ ...r, supervisor: r.supervisor_name });

router.get('/', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT u.id, u.dni, u.name, u.email, u.role, u.supervisor_name, u.active,
              c.name AS campaign_name, c.id AS campaign_id
       FROM users u LEFT JOIN campaigns c ON c.id = u.campaign_id
       WHERE u.tenant_id=$1 AND u.active=true
       ORDER BY u.role DESC, u.name ASC`, [req.user.tenantId]);
    res.json(rows.map(toApi));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { dni, name, email, password, supervisorName, campaignId } = req.body || {};
    if (!dni || !name || !password) return res.status(400).json({ error: 'dni, name y password son requeridos' });
    if (String(password).length < MIN_PWD) return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_PWD} caracteres` });
    const hash = await hashPwd(String(password));
    const { rows: [u] } = await query(
      `INSERT INTO users (tenant_id, campaign_id, dni, name, email, password_hash, role, supervisor_name)
       VALUES ($1,$2,$3,$4,$5,$6,'advisor',$7)
       ON CONFLICT (tenant_id, dni) DO UPDATE SET active=true, name=EXCLUDED.name,
         email=EXCLUDED.email, password_hash=EXCLUDED.password_hash, supervisor_name=EXCLUDED.supervisor_name
         WHERE users.active = false AND users.role='advisor'
       RETURNING id, dni, name, email, role, supervisor_name, campaign_id`,
      [req.user.tenantId, campaignId || req.user.campaignId, String(dni).trim(), String(name).trim(),
       email || null, hash, supervisorName || null]);
    if (!u) return res.status(409).json({ error: 'Ese legajo ya existe' });
    res.status(201).json(toApi(u));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear usuario' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { name, email, password, supervisorName, campaignId } = req.body || {};
    const sets = [], vals = [];
    const add = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (name !== undefined) add('name', name);
    if (email !== undefined) add('email', email || null);
    if (supervisorName !== undefined) add('supervisor_name', supervisorName || null);
    if (campaignId !== undefined) add('campaign_id', campaignId);
    if (password) {
      if (String(password).length < MIN_PWD) return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_PWD} caracteres` });
      add('password_hash', await hashPwd(String(password)));
    }
    if (!sets.length) return res.status(400).json({ error: 'Nada que actualizar' });
    vals.push(req.params.id, req.user.tenantId);
    const { rows: [u] } = await query(
      `UPDATE users SET ${sets.join(', ')} WHERE id=$${vals.length - 1} AND tenant_id=$${vals.length}
       RETURNING id, dni, name, email, role, supervisor_name, active`, vals);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json(toApi(u));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar usuario' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    if (req.params.id === req.user.id) return res.status(400).json({ error: 'No podés eliminar tu propio usuario' });
    await withTx(async c => {
      const { rowCount } = await c.query(
        'UPDATE users SET active=false WHERE id=$1 AND tenant_id=$2', [req.params.id, req.user.tenantId]);
      if (rowCount) await c.query(
        'UPDATE sessions SET active=false, logout_time=NOW() WHERE user_id=$1 AND active=true', [req.params.id]);
    });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar usuario' });
  }
});

// Carga masiva (Excel de jornadas). Contraseñas iguales se hashean una sola vez.
router.post('/bulk', async (req, res) => {
  try {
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
      if (pwd.length < MIN_PWD) return res.status(400).json({ error: `Asesor ${dni}: falta contraseña (mín. ${MIN_PWD}) y no hay DEFAULT_ADVISOR_PASSWORD` });
      byDni.set(dni, { dni, name, email: a.email || null, sup: a.supervisorName || null, hash: await hashFor(pwd) });
    }
    const rows = [...byDni.values()];

    const out = await withTx(async c => {
      const { rows: res2 } = await c.query(
        `INSERT INTO users (tenant_id, campaign_id, dni, name, email, password_hash, role, supervisor_name)
         SELECT $1, $2, x.dni, x.name, x.email, x.hash, 'advisor', x.sup
         FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS x(dni, name, email, hash, sup)
         ON CONFLICT (tenant_id, dni) DO UPDATE SET
           name = EXCLUDED.name,
           email = COALESCE(EXCLUDED.email, users.email),
           supervisor_name = COALESCE(EXCLUDED.supervisor_name, users.supervisor_name),
           active = true
           WHERE users.role = 'advisor'
         RETURNING (xmax = 0) AS inserted`,
        [req.user.tenantId, req.user.campaignId, rows.map(r => r.dni), rows.map(r => r.name),
         rows.map(r => r.email), rows.map(r => r.hash), rows.map(r => r.sup)]);
      return res2;
    });
    const created = out.filter(r => r.inserted).length;
    res.json({ ok: true, created, updated: out.length - created, total: rows.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error en carga masiva' });
  }
});

module.exports = router;
