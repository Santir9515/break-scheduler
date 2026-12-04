const router = require('express').Router();
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { isValidTime } = require('../lib/time');
const { INTERVALS } = require('../lib/breakAlgo');

router.use(authenticate);

const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const cell = r => (r.is_off ? 'OFF' : { start: r.start_time?.slice(0, 5), end: r.end_time?.slice(0, 5) });

// Todas las jornadas del tenant agrupadas por legajo
const weeklyAll = async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT ws.day_name, ws.start_time, ws.end_time, ws.is_off, u.dni
       FROM weekly_schedules ws JOIN users u ON u.id = ws.user_id
       WHERE ws.tenant_id=$1 AND u.active=true`, [req.user.tenantId]);
    const out = {};
    for (const r of rows) (out[r.dni] ||= {})[r.day_name] = cell(r);
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener jornadas' });
  }
};
router.get('/weekly', supervisorOnly, weeklyAll);
router.get('/weekly/all', supervisorOnly, weeklyAll);

// Jornada de un usuario (supervisor, o el propio asesor)
router.get('/weekly/:userId', async (req, res) => {
  try {
    if (req.user.role !== 'supervisor' && req.params.userId !== req.user.id) {
      return res.status(403).json({ error: 'Sin permiso' });
    }
    const { rows } = await query(
      `SELECT day_name, start_time, end_time, is_off FROM weekly_schedules
       WHERE user_id=$1 AND tenant_id=$2`, [req.params.userId, req.user.tenantId]);
    const out = {};
    for (const r of rows) out[r.day_name] = cell(r);
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener jornada' });
  }
});

const normalize = list => {
  const bad = list.find(s => !DAYS.includes(s.dayName) || (!s.isOff && (!isValidTime(s.startTime) || !isValidTime(s.endTime))));
  return bad ? `Jornada inválida: ${JSON.stringify(bad).slice(0, 120)}` : null;
};

const upsert = (c, tenantId, userIds, list) => c.query(
  `INSERT INTO weekly_schedules (user_id, tenant_id, day_name, start_time, end_time, is_off)
   SELECT x.uid::uuid, $1, x.day, NULLIF(x.st,'')::time, NULLIF(x.en,'')::time, x.off
   FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::boolean[]) AS x(uid, day, st, en, off)
   ON CONFLICT (user_id, day_name) DO UPDATE SET
     start_time=EXCLUDED.start_time, end_time=EXCLUDED.end_time,
     is_off=EXCLUDED.is_off, updated_at=NOW()`,
  [tenantId, userIds, list.map(s => s.dayName), list.map(s => (s.isOff ? '' : s.startTime)),
   list.map(s => (s.isOff ? '' : s.endTime)), list.map(s => !!s.isOff)]);

// Por userId
router.post('/weekly/bulk', supervisorOnly, async (req, res) => {
  try {
    const { schedules } = req.body || {};
    if (!Array.isArray(schedules)) return res.status(400).json({ error: 'schedules debe ser array' });
    const err = normalize(schedules);
    if (err) return res.status(400).json({ error: err });
    const ids = [...new Set(schedules.map(s => s.userId))];
    const { rows } = await query('SELECT id FROM users WHERE tenant_id=$1 AND id = ANY($2::uuid[])', [req.user.tenantId, ids]);
    if (rows.length !== ids.length) return res.status(400).json({ error: 'Hay usuarios que no pertenecen a tu organización' });
    await withTx(c => upsert(c, req.user.tenantId, schedules.map(s => s.userId), schedules));
    res.json({ ok: true, count: schedules.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar jornadas' });
  }
});

// Por legajo (lo que usa la carga desde Excel)
router.post('/weekly/bulk-by-dni', supervisorOnly, async (req, res) => {
  try {
    const { schedules } = req.body || {};
    if (!Array.isArray(schedules)) return res.status(400).json({ error: 'schedules debe ser array' });
    const err = normalize(schedules);
    if (err) return res.status(400).json({ error: err });
    const { rows } = await query('SELECT id, dni FROM users WHERE tenant_id=$1 AND active=true', [req.user.tenantId]);
    const byDni = new Map(rows.map(r => [r.dni, r.id]));
    const ok = schedules.filter(s => byDni.has(String(s.dni)));
    await withTx(c => upsert(c, req.user.tenantId, ok.map(s => byDni.get(String(s.dni))), ok));
    res.json({ ok: true, count: ok.length, skipped: schedules.length - ok.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar jornadas' });
  }
});

// Requerido de Claro { lunes: { "00:00": 4, ... } }
router.get('/required', async (req, res) => {
  try {
    const { dayName } = req.query;
    const campaignId = req.query.campaignId || req.user.campaignId || null;
    const params = [req.user.tenantId, campaignId];
    let q = `SELECT day_name, "interval" AS iv, required FROM required_intervals
             WHERE tenant_id=$1 AND campaign_id IS NOT DISTINCT FROM $2`;
    if (dayName) { params.push(dayName); q += ` AND day_name=$${params.length}`; }
    const { rows } = await query(q, params);
    const out = {};
    for (const r of rows) (out[r.day_name] ||= {})[r.iv] = r.required;
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener requerido' });
  }
});

router.post('/required/bulk', supervisorOnly, async (req, res) => {
  try {
    const { required } = req.body || {};
    const campaignId = req.body?.campaignId || req.user.campaignId;
    if (!required || typeof required !== 'object') return res.status(400).json({ error: 'required inválido' });
    if (!campaignId) return res.status(400).json({ error: 'El usuario no tiene campaña asignada' });

    const days = [], ivs = [], counts = [];
    for (const [day, map] of Object.entries(required)) {
      if (!DAYS.includes(day)) return res.status(400).json({ error: `Día inválido: ${day}` });
      for (const [iv, n] of Object.entries(map || {})) {
        if (!INTERVALS.includes(iv)) return res.status(400).json({ error: `Intervalo inválido: ${iv}` });
        const v = Math.max(0, Math.round(Number(n) || 0));
        days.push(day); ivs.push(iv); counts.push(v);
      }
    }
    await withTx(c => c.query(
      `INSERT INTO required_intervals (tenant_id, campaign_id, day_name, "interval", required)
       SELECT $1, $2, x.d, x.i, x.r FROM unnest($3::text[], $4::text[], $5::int[]) AS x(d, i, r)
       ON CONFLICT (tenant_id, campaign_id, day_name, "interval")
       DO UPDATE SET required=EXCLUDED.required, updated_at=NOW()`,
      [req.user.tenantId, campaignId, days, ivs, counts]));
    res.json({ ok: true, count: counts.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar requerido' });
  }
});

module.exports = router;
