const router = require('express').Router();
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { todayISO, addDays, dayNameOf, isValidTime, lunchFor, t2m, m2t } = require('../lib/time');
const { pickBreak } = require('../lib/breakAlgo');
const { requiredMap, lock } = require('../lib/breakService');

router.use(authenticate, supervisorOnly);
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

// Breaks planificados de una fecha
router.get('/', async (req, res) => {
  try {
    const date = isDate(req.query.date) ? req.query.date : addDays(todayISO(), 1);
    const { rows } = await query(
      `SELECT b.id, b.user_id, b.break_start, b.break_end, b.lunch_mins, b.reassigned, b.confirmed,
              b.plan_start AS start_time, b.plan_end AS end_time, u.name, u.dni
       FROM breaks b JOIN users u ON u.id = b.user_id
       WHERE b.tenant_id=$1 AND b.planned_date=$2 AND (b.planned = true OR b.confirmed = true)
       ORDER BY b.break_start, u.name`, [req.user.tenantId, date]);
    res.json({ date, dayName: dayNameOf(date), breaks: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener breaks planificados' });
  }
});

// Genera breaks para todos los asesores con jornada ese día (reemplaza los planificados anteriores)
router.post('/generate', async (req, res) => {
  try {
    const date = isDate(req.body?.date) ? req.body.date : addDays(todayISO(), 1);
    const dayName = dayNameOf(date);
    const tenantId = req.user.tenantId;

    const total = await withTx(async c => {
      await lock(c, tenantId);
      const { rows: advs } = await c.query(
        `SELECT u.id, u.campaign_id, ws.start_time, ws.end_time
         FROM users u JOIN weekly_schedules ws ON ws.user_id = u.id AND ws.day_name=$2
         WHERE u.tenant_id=$1 AND u.active=true AND u.role='advisor'
           AND ws.is_off=false AND ws.start_time IS NOT NULL AND ws.end_time IS NOT NULL
         ORDER BY ws.start_time, u.name`, [tenantId, dayName]);

      await c.query('DELETE FROM breaks WHERE tenant_id=$1 AND planned=true AND planned_date=$2', [tenantId, date]);

      const items = advs.map(a => ({
        userId: a.id, campaignId: a.campaign_id,
        start: a.start_time.slice(0, 5), end: a.end_time.slice(0, 5),
        lunchMins: lunchFor(a.start_time, a.end_time), breakStart: null,
      }));
      const reqCache = new Map();
      const reqFor = async cid => {
        if (!reqCache.has(cid)) reqCache.set(cid, await requiredMap(c, tenantId, cid, dayName));
        return reqCache.get(cid);
      };

      // Los turnos con break se consideran "presentes" en el mapa; los pendientes entran sin break
      for (const it of items) {
        if (!it.lunchMins) continue;
        it.breakStart = pickBreak(it.userId, it.start, it.end, it.lunchMins, items, await reqFor(it.campaignId));
      }
      const ready = items.filter(i => i.breakStart);
      if (ready.length) {
        await c.query(
          `INSERT INTO breaks (user_id, tenant_id, break_start, break_end, lunch_mins,
                               planned, planned_date, plan_start, plan_end)
           SELECT x.uid::uuid, $1, x.bs::time, x.be::time, x.lm, true, $2::date, x.ps::time, x.pe::time
           FROM unnest($3::text[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[])
                AS x(uid, bs, be, lm, ps, pe)`,
          [tenantId, date, ready.map(i => i.userId), ready.map(i => i.breakStart),
           ready.map(i => m2t(t2m(i.breakStart) + i.lunchMins)), ready.map(i => i.lunchMins),
           ready.map(i => i.start), ready.map(i => i.end)]);
      }
      return ready.length;
    });
    res.json({ ok: true, total, date, dayName });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al generar breaks planificados' });
  }
});

// Ajuste manual de un break planificado
router.put('/:breakId', async (req, res) => {
  try {
    const { breakStart, lunchMins } = req.body || {};
    if (!isValidTime(breakStart)) return res.status(400).json({ error: 'breakStart inválido (HH:MM)' });
    const lm = Math.round(Number(lunchMins));
    if (!(lm > 0 && lm <= 240)) return res.status(400).json({ error: 'lunchMins inválido' });
    const { rows: [b] } = await query(
      `UPDATE breaks SET break_start=$1::time, break_end=$2::time, lunch_mins=$3, reassigned=true,
              reassign_reason='manual_supervisor', assigned_at=NOW()
       WHERE id=$4 AND tenant_id=$5 AND planned=true RETURNING *`,
      [breakStart, m2t(t2m(breakStart) + lm), lm, req.params.breakId, req.user.tenantId]);
    if (!b) return res.status(404).json({ error: 'Break planificado no encontrado' });
    res.json(b);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al ajustar break' });
  }
});

module.exports = router;
