const router = require('express').Router();
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { todayISO, addDays, isValidTime, lunchFor } = require('../lib/time');
const { reassignPending, emitAssigned, advisoryLock, reassignmentAlert, emitReassigned } = require('../lib/breakService');

router.use(authenticate);

// Supervisor: sesiones activas (hoy y turnos noche que arrancaron ayer)
router.get('/', supervisorOnly, handle(async (req, res) => {
  const { rows } = await query(
    `SELECT s.*, u.name, u.dni, u.email, u.supervisor_name,
            b.break_start, b.break_end, b.lunch_mins AS break_lunch_mins, b.id AS break_id
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN breaks b ON b.session_id = s.id
     WHERE s.tenant_id=$1 AND s.active = true AND s.day_date >= $2
     ORDER BY s.login_time ASC`,
    [req.user.tenantId, addDays(todayISO(), -1)]);
  res.json(rows);
}, 'Error al obtener sesiones'));

// Asesor: confirma jornada y abre sesión
router.post('/', handle(async (req, res) => {
  const { actualStart, actualEnd, plannedStart, plannedEnd } = req.body || {};
  if (!isValidTime(actualStart) || !isValidTime(actualEnd)) {
    return res.status(400).json({ error: 'actualStart y actualEnd deben tener formato HH:MM' });
  }
  const today = todayISO();
  const lunchMins = lunchFor(actualStart, actualEnd);

  const session = await withTx(async c => {
    await advisoryLock(c, `login:${req.user.id}`); // dos logins simultáneos del mismo asesor no duplican sesión
    await c.query(
      `UPDATE sessions SET active=false, logout_time=NOW()
       WHERE user_id=$1 AND active=true`, [req.user.id]);
    const { rows: [s] } = await c.query(
      `INSERT INTO sessions (user_id, tenant_id, day_date, actual_start, actual_end,
                             planned_start, planned_end, lunch_mins)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.user.id, req.user.tenantId, today, actualStart, actualEnd,
       isValidTime(plannedStart) ? plannedStart : actualStart,
       isValidTime(plannedEnd) ? plannedEnd : actualEnd, lunchMins]);

    // Si el asesor entra con la misma jornada planificada, confirma el break planificado del día
    await c.query(
      `UPDATE breaks SET session_id=$1, planned=false, confirmed=true
       WHERE user_id=$2 AND planned=true AND planned_date=$3
         AND plan_start=$4::time AND plan_end=$5::time AND lunch_mins=$6`,
      [s.id, req.user.id, today, actualStart, actualEnd, lunchMins]);
    return s;
  });
  res.status(201).json(session);
}, 'Error al crear sesión'));

// Sesión propia activa
router.get('/me', handle(async (req, res) => {
  const { rows } = await query(
    `SELECT s.*, b.break_start, b.break_end, b.lunch_mins AS break_lunch_mins, b.id AS break_id
     FROM sessions s LEFT JOIN breaks b ON b.session_id = s.id
     WHERE s.user_id=$1 AND s.active = true
     ORDER BY s.login_time DESC LIMIT 1`, [req.user.id]);
  res.json(rows[0] || null);
}, 'Error al obtener sesión'));

// Cierra una sesión: el propio asesor (logout) o un supervisor. Reasigna los breaks pendientes del resto.
router.delete('/:id', handle(async (req, res) => {
  const out = await withTx(async c => {
    const { rows: [s] } = await c.query(
      `UPDATE sessions SET active=false, logout_time=NOW()
       WHERE id=$1 AND tenant_id=$2 AND active=true
         AND ($3 = 'supervisor' OR user_id = $4)
       RETURNING *`,
      [req.params.id, req.user.tenantId, req.user.role, req.user.id]);
    if (!s) return null;
    const changed = await reassignPending(c, req.user.tenantId, s.day_date);
    const reason = req.user.role === 'supervisor' && s.user_id !== req.user.id ? 'supervisor' : 'logout';
    const alert = await reassignmentAlert(c, { tenantId: req.user.tenantId, reason, leavingUserIds: [s.user_id], changed });
    return { s, changed, alert };
  });
  if (!out) return res.status(404).json({ error: 'Sesión no encontrada' });

  const io = req.app.get('io');
  io?.to(req.user.tenantId).emit('session:ended', { sessionId: out.s.id, userId: out.s.user_id });
  out.changed.forEach(ev => emitAssigned(io, req.user.tenantId, ev));
  emitReassigned(io, req.user.tenantId, out.alert);
  // reassignment solo para supervisores: el asesor no necesita los nombres de sus compañeros
  res.json({ ok: true, session: out.s, reassigned: out.changed.length, changed: out.changed,
    ...(req.user.role === 'supervisor' && out.alert ? { reassignment: out.alert } : {}) });
}, 'Error al finalizar sesión'));

module.exports = router;
