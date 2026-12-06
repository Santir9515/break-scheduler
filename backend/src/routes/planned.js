const router = require('express').Router();
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { todayISO, addDays, dayNameOf, isValidTime, t2m, m2t } = require('../lib/time');
const { planDay } = require('../lib/breakService');

router.use(authenticate, supervisorOnly);
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const dateOrTomorrow = d => (isDate(d) ? d : addDays(todayISO(), 1));

// Breaks planificados de una fecha
router.get('/', handle(async (req, res) => {
  const date = dateOrTomorrow(req.query.date);
  const { rows } = await query(
    `SELECT b.id, b.user_id, b.break_start, b.break_end, b.lunch_mins, b.reassigned, b.confirmed,
            b.plan_start AS start_time, b.plan_end AS end_time, u.name, u.dni
     FROM breaks b JOIN users u ON u.id = b.user_id
     WHERE b.tenant_id=$1 AND b.planned_date=$2 AND (b.planned = true OR b.confirmed = true)
     ORDER BY b.break_start, u.name`, [req.user.tenantId, date]);
  res.json({ date, dayName: dayNameOf(date), breaks: rows });
}, 'Error al obtener breaks planificados'));

// Genera breaks para todos los asesores con jornada ese día (reemplaza los planificados anteriores)
router.post('/generate', handle(async (req, res) => {
  const date = dateOrTomorrow(req.body?.date);
  const total = await withTx(c => planDay(c, req.user.tenantId, date));
  res.json({ ok: true, total, date, dayName: dayNameOf(date) });
}, 'Error al generar breaks planificados'));

// Ajuste manual de un break planificado
router.put('/:breakId', handle(async (req, res) => {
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
}, 'Error al ajustar break'));

module.exports = router;
