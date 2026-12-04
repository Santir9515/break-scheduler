const { query } = require('../db');
const { pickBreak } = require('./breakAlgo');
const { t2m, m2t, dayNameOf, nowMins, todayISO } = require('./time');

const lock = (client, tenantId) =>
  client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`breaks:${tenantId}`]);

// Mapa de requerido { "00:00": n } para una campaña y día de la semana
const requiredMap = async (client, tenantId, campaignId, dayName) => {
  const { rows } = await client.query(
    `SELECT "interval" AS iv, required FROM required_intervals
     WHERE tenant_id=$1 AND day_name=$2 AND campaign_id IS NOT DISTINCT FROM $3`,
    [tenantId, dayName, campaignId || null]);
  const m = {};
  for (const r of rows) m[r.iv] = r.required;
  return m;
};

// Sesiones activas de una fecha, con su break actual (formato interno del algoritmo)
const activeSessionsOf = async (client, tenantId, dateISO) => {
  const { rows } = await client.query(
    `SELECT s.id, s.user_id, s.actual_start, s.actual_end, s.lunch_mins, s.login_time,
            u.campaign_id, b.break_start, b.id AS break_id
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN breaks b ON b.session_id = s.id
     WHERE s.tenant_id=$1 AND s.day_date=$2 AND s.active = true`,
    [tenantId, dateISO]);
  return rows.map(r => ({
    sessionId: r.id, userId: r.user_id, campaignId: r.campaign_id,
    start: r.actual_start.slice(0, 5), end: r.actual_end.slice(0, 5),
    lunchMins: r.lunch_mins, loginTime: r.login_time,
    breakStart: r.break_start ? r.break_start.slice(0, 5) : null, breakId: r.break_id,
  }));
};

const saveBreak = async (client, s, tenantId, breakStart, reason) => {
  const breakEnd = m2t(t2m(breakStart) + s.lunchMins);
  const { rows } = await client.query(
    `INSERT INTO breaks (session_id, user_id, tenant_id, break_start, break_end, lunch_mins)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (session_id) DO UPDATE SET
       break_start=EXCLUDED.break_start, break_end=EXCLUDED.break_end,
       assigned_at=NOW(), reassigned=true, reassign_reason=$7
     RETURNING *`,
    [s.sessionId, s.userId, tenantId, breakStart, breakEnd, s.lunchMins, reason]);
  return rows[0];
};

// Asigna (o reasigna con force) el break de una sesión. Debe llamarse dentro de una transacción.
const assignForSession = async (client, tenantId, sessionId, { force = false, reason = 'manual_supervisor' } = {}) => {
  await lock(client, tenantId);
  const { rows: [sess] } = await client.query(
    'SELECT id, day_date FROM sessions WHERE id=$1 AND tenant_id=$2 AND active = true', [sessionId, tenantId]);
  if (!sess) return null;
  const all = await activeSessionsOf(client, tenantId, sess.day_date);
  const me = all.find(s => s.sessionId === sessionId);
  if (!me) return null;
  if (me.breakStart && !force) {
    const { rows: [b] } = await client.query('SELECT * FROM breaks WHERE session_id=$1', [sessionId]);
    return { row: b, created: false };
  }
  const reqMap = await requiredMap(client, tenantId, me.campaignId, dayNameOf(sess.day_date));
  const bs = pickBreak(me.userId, me.start, me.end, me.lunchMins, all, reqMap);
  if (!bs) return null;
  const row = await saveBreak(client, me, tenantId, bs, force ? reason : 'auto_assign');
  return { row, created: true, userId: me.userId };
};

// Reasigna los breaks que todavía no empezaron (se llama al terminar una sesión)
const reassignPending = async (client, tenantId, dateISO = todayISO()) => {
  await lock(client, tenantId);
  const all = await activeSessionsOf(client, tenantId, dateISO);
  const isToday = dateISO === todayISO();
  const nm = nowMins();
  const changed = [];
  for (const s of all) {
    if (!s.breakStart) continue;                       // sin break: lo asigna el job
    if (isToday && t2m(s.breakStart) <= nm) continue;  // ya empezó o pasó
    const reqMap = await requiredMap(client, tenantId, s.campaignId, dayNameOf(dateISO));
    const nb = pickBreak(s.userId, s.start, s.end, s.lunchMins, all, reqMap);
    if (nb && nb !== s.breakStart) {
      const row = await saveBreak(client, s, tenantId, nb, 'auto_logout');
      s.breakStart = nb;
      changed.push({ sessionId: s.sessionId, userId: s.userId, breakStart: row.break_start.slice(0, 5),
        breakEnd: row.break_end.slice(0, 5), lunchMins: s.lunchMins });
    }
  }
  return changed;
};

const emitAssigned = (io, tenantId, ev) => io?.to(tenantId).emit('break:assigned', ev);

module.exports = { assignForSession, reassignPending, activeSessionsOf, requiredMap, emitAssigned, lock };
