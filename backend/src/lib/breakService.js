const crypto = require('crypto');
const { pickBreak, planBreaks, estimateBreaks } = require('./breakAlgo');
const { t2m, m2t, dayNameOf, nowMins, todayISO, lunchFor, addDays } = require('./time');

// Bloqueo de PostgreSQL hasta el fin de la transacción, por clave de texto
const advisoryLock = (client, key) => client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
// Un solo cálculo de breaks a la vez por organización
const lock = (client, tenantId) => advisoryLock(client, `breaks:${tenantId}`);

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

// Sesiones activas de la fecha y de los días vecinos (un turno nocturno de ayer sigue trabajando hoy
// a la madrugada, y uno de hoy puede seguir mañana), con su break actual. dayDate: fecha de la sesión.
const activeSessionsOf = async (client, tenantId, dateISO) => {
  const { rows } = await client.query(
    `SELECT s.id, s.user_id, s.day_date, s.actual_start, s.actual_end, s.lunch_mins, s.login_time,
            u.campaign_id, b.break_start, b.id AS break_id
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN breaks b ON b.session_id = s.id
     WHERE s.tenant_id=$1 AND s.day_date BETWEEN $2 AND $3 AND s.active = true`,
    [tenantId, addDays(dateISO, -1), addDays(dateISO, 1)]);
  return rows.map(r => ({
    sessionId: r.id, userId: r.user_id, campaignId: r.campaign_id, dayDate: r.day_date,
    start: r.actual_start.slice(0, 5), end: r.actual_end.slice(0, 5),
    lunchMins: r.lunch_mins, loginTime: r.login_time,
    breakStart: r.break_start ? r.break_start.slice(0, 5) : null, breakId: r.break_id,
  }));
};

// Las demás sesiones ubicadas en la línea de tiempo de `me` (offset en minutos por día de diferencia)
const relativeTo = (all, me) => all.map(s => ({
  ...s, offset: Math.round((Date.parse(s.dayDate) - Date.parse(me.dayDate)) / 86400000) * 1440,
}));

// Requerido del día del turno y del siguiente (lo posterior a medianoche se compara con el del día siguiente)
const requiredMapsFor = async (client, tenantId, s) => [
  await requiredMap(client, tenantId, s.campaignId, dayNameOf(s.dayDate)),
  await requiredMap(client, tenantId, s.campaignId, dayNameOf(addDays(s.dayDate, 1))),
];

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

// "Ahora" en la línea de tiempo de una sesión: minutos desde las 00:00 de su fecha (pasa de 1440 al día siguiente)
const nowOn = (dayDate, today = todayISO(), nm = nowMins()) =>
  nm + Math.round((Date.parse(today) - Date.parse(dayDate)) / 86400000) * 1440;

// Asigna (o reasigna con force) el break de una sesión. Debe llamarse dentro de una transacción.
// Nunca asigna un horario que ya pasó. Si no queda ninguno devuelve { missed: true }; si la sesión no
// tenía break, la marca (break_missed_at) y firstTime dice si es la primera vez, para avisar una sola.
const assignForSession = async (client, tenantId, sessionId, { force = false, reason = 'manual_supervisor' } = {}) => {
  await lock(client, tenantId);
  const { rows: [sess] } = await client.query(
    'SELECT id, day_date FROM sessions WHERE id=$1 AND tenant_id=$2 AND active = true', [sessionId, tenantId]);
  if (!sess) return null;
  const active = await activeSessionsOf(client, tenantId, sess.day_date);
  const me = active.find(s => s.sessionId === sessionId);
  if (!me) return null;
  if (me.breakStart && !force) {
    const { rows: [b] } = await client.query('SELECT * FROM breaks WHERE session_id=$1', [sessionId]);
    return { row: b, created: false };
  }
  const all = [...active, ...await withEstimates(client, tenantId, active, await expectedOf(client, tenantId, sess.day_date))];
  const [reqMap, reqNext] = await requiredMapsFor(client, tenantId, me);
  const bs = pickBreak(me.userId, me.start, me.end, me.lunchMins, relativeTo(all, me), reqMap, reqNext, nowOn(me.dayDate));
  if (!bs) {
    if (!me.lunchMins) return null;
    if (me.breakStart) return { missed: true, firstTime: false, userId: me.userId, kept: true }; // queda el que tenía
    const { rowCount } = await client.query(
      'UPDATE sessions SET break_missed_at=NOW() WHERE id=$1 AND break_missed_at IS NULL', [sessionId]);
    return { missed: true, firstTime: rowCount > 0, userId: me.userId, start: me.start, end: me.end };
  }
  const row = await saveBreak(client, me, tenantId, bs, force ? reason : 'auto_assign');
  return { row, created: true, userId: me.userId };
};

// ¿El break ya empezó? Todo se mide en minutos desde las 00:00 del día de la sesión (dateISO):
// un break anterior a la hora de entrada es del día siguiente (turno que cruza la medianoche), y
// "ahora" suma 24 h por cada día que pasó desde dateISO. Así, en un turno de 22:00 a 06:00, a las 23:00
// un break a la 01:30 todavía no empezó, y a las 02:00 del día siguiente uno a las 00:30 ya pasó.
// lead: además lo da por empezado si arranca en menos de esos minutos.
const breakAlreadyStarted = ({ start, breakStart }, dateISO, today, nm, lead = 0) => {
  const days = Math.round((Date.parse(today) - Date.parse(dateISO)) / 86400000);
  let bsm = t2m(breakStart);
  if (bsm < t2m(start)) bsm += 1440;
  const now = nm + days * 1440;
  return bsm <= now || bsm < now + lead;
};

// Al reasignar no se mueve un break que empieza en menos de estos minutos: el asesor ya cuenta con ese
// horario. Con la estimación de los que no entraron, en la semana del 11 al 17/12/2026 mover los breaks
// hasta el último minuto no mejoró nada y fueron 161 movimientos; con 2 horas quedó igual o mejor y
// fueron 48 (docs/PRUEBAS-ALGORITMO.md).
const REASSIGN_LEAD_MINS = 120;

// Reasigna los breaks que todavía no empezaron (se llama al terminar una sesión). Revisa las sesiones
// de la fecha y de los días vecinos: si se va un nocturno de ayer, puede cambiar la madrugada de hoy.
// Cuenta también a los que todavía no entraron (expectedOf, con su break estimado): sin ellos, los
// intervalos siguientes parecen vacíos y todos los breaks se corrían al primer horario libre. Un break
// solo se mueve si el horario nuevo es estrictamente mejor que el que tiene, y nunca si empieza en
// menos de REASSIGN_LEAD_MINS.
const reassignPending = async (client, tenantId, dateISO = todayISO(), today = todayISO(), nm = nowMins()) => {
  await lock(client, tenantId);
  const active = await activeSessionsOf(client, tenantId, dateISO);
  const all = [...active, ...await withEstimates(client, tenantId, active, await expectedOf(client, tenantId, dateISO, today, nm))];
  const changed = [];
  for (const s of active) {
    if (!s.breakStart) continue;                       // sin break: lo asigna el job
    if (breakAlreadyStarted(s, s.dayDate, today, nm, REASSIGN_LEAD_MINS)) continue; // ya empezó o está por empezar
    const [reqMap, reqNext] = await requiredMapsFor(client, tenantId, s);
    const nb = pickBreak(s.userId, s.start, s.end, s.lunchMins, relativeTo(all, s), reqMap, reqNext,
      nowOn(s.dayDate, today, nm), s.breakStart);
    if (nb && nb !== s.breakStart) {
      const row = await saveBreak(client, s, tenantId, nb, 'auto_logout');
      s.breakStart = nb;
      changed.push(breakEvent(row));
    }
  }
  return changed;
};

// Jornadas (de la semana tipo) de los asesores activos para un día de la semana
const schedulesOf = async (client, tenantId, dayName) => {
  const { rows } = await client.query(
    `SELECT u.id, u.campaign_id, ws.start_time, ws.end_time
     FROM users u JOIN weekly_schedules ws ON ws.user_id = u.id AND ws.day_name=$2
     WHERE u.tenant_id=$1 AND u.active=true AND u.role='advisor'
       AND ws.is_off=false AND ws.start_time IS NOT NULL AND ws.end_time IS NOT NULL
     ORDER BY ws.start_time, u.name`, [tenantId, dayName]);
  return rows.map(a => ({
    userId: a.id, campaignId: a.campaign_id,
    start: a.start_time.slice(0, 5), end: a.end_time.slice(0, 5),
    lunchMins: lunchFor(a.start_time, a.end_time), breakStart: null,
  }));
};

// Jornadas de un día vecino ubicadas en la línea de tiempo del día planificado (offset ±1440), con el
// break que ya tengan planificado para esa jornada (si no tienen, cuentan trabajando todo el turno)
const neighborDay = async (client, tenantId, dateISO, offset) => {
  const items = await schedulesOf(client, tenantId, dayNameOf(dateISO));
  const { rows } = await client.query(
    `SELECT user_id, break_start, plan_start FROM breaks
     WHERE tenant_id=$1 AND planned_date=$2 AND (planned = true OR confirmed = true)`, [tenantId, dateISO]);
  const planned = new Map(rows.filter(r => r.break_start && r.plan_start)
    .map(r => [`${r.user_id}|${r.plan_start.slice(0, 5)}`, r.break_start.slice(0, 5)]));
  return items.map(it => ({ ...it, offset, breakStart: planned.get(`${it.userId}|${it.start}`) || null }));
};

// Los que todavía no entraron: jornadas de la fecha y de los días vecinos (con su break planificado)
// que aún no empezaron y de asesores sin sesión ese día. Al asignar en vivo cuentan como presentes
// desde su hora de entrada, igual que en el plan del día. Si ya pasó su hora y no se loguearon, se los
// toma como ausentes. dayDate: fecha de la jornada (para ubicarlos con relativeTo).
const expectedOf = async (client, tenantId, dateISO, today = todayISO(), nm = nowMins()) => {
  const { rows } = await client.query(
    `SELECT DISTINCT user_id, day_date FROM sessions WHERE tenant_id=$1 AND day_date BETWEEN $2 AND $3`,
    [tenantId, addDays(dateISO, -1), addDays(dateISO, 1)]);
  const logged = new Set(rows.map(r => `${r.user_id}|${r.day_date}`));
  const out = [];
  for (const n of [-1, 0, 1]) {
    const day = addDays(dateISO, n);
    const shift = Math.round((Date.parse(day) - Date.parse(today)) / 86400000) * 1440;
    for (const it of await neighborDay(client, tenantId, day, 0)) {
      if (logged.has(`${it.userId}|${day}`)) continue;  // ya entró (o entró y se fue)
      if (t2m(it.start) + shift <= nm) continue;         // ya tendría que haber entrado: ausente
      out.push({ ...it, dayDate: day, sessionId: null, expected: true });
    }
  }
  return out;
};

// Les estima el break a los que todavía no entraron (expectedOf), en orden de entrada, viendo a los que
// ya están (active) y a los demás que faltan entrar. Sin la estimación cuentan trabajando todo el turno
// y los breaks de los que ya están se amontonan en los intervalos que después quedan cortos. Un break
// planificado (plan del día) se conserva salvo que haya uno estrictamente mejor. Muta y devuelve expected.
const withEstimates = async (client, tenantId, active, expected) => {
  const all = [...active, ...expected];
  const reqs = new Map();
  const reqOf = async s => {
    const k = `${s.campaignId || '-'}|${s.dayDate}`;
    if (!reqs.has(k)) reqs.set(k, await requiredMapsFor(client, tenantId, s));
    return reqs.get(k);
  };
  for (const s of expected) await reqOf(s);
  for (const day of [...new Set(expected.map(s => s.dayDate))].sort()) {
    const view = relativeTo(all, { dayDate: day }); // misma posición que en all
    const idx = all.map((s, i) => i).filter(i => all[i].expected && all[i].dayDate === day);
    estimateBreaks(idx.map(i => view[i]), view, s => reqs.get(`${s.campaignId || '-'}|${s.dayDate}`));
    for (const i of idx) all[i].breakStart = view[i].breakStart;
  }
  return expected;
};

// Planifica los breaks de una fecha para todos los asesores con jornada ese día
// (reemplaza los planificados anteriores). Debe llamarse dentro de una transacción. Devuelve la cantidad.
// Igual que los breaks del día, mide todo en una línea de tiempo continua: el nocturno de la noche
// anterior (p. ej. 22–06) cubre la madrugada, las jornadas del día siguiente cuentan después de
// medianoche, y lo posterior a medianoche se compara con el requerido del día siguiente.
const planDay = async (client, tenantId, dateISO) => {
  const dayName = dayNameOf(dateISO);
  const nextName = dayNameOf(addDays(dateISO, 1));
  await lock(client, tenantId);
  const items = await schedulesOf(client, tenantId, dayName);

  await client.query('DELETE FROM breaks WHERE tenant_id=$1 AND planned=true AND planned_date=$2', [tenantId, dateISO]);

  const neighbors = [
    ...await neighborDay(client, tenantId, addDays(dateISO, -1), -1440),
    ...await neighborDay(client, tenantId, addDays(dateISO, 1), 1440),
  ];
  const reqCache = new Map();
  const reqFor = async (cid, dn) => {
    const k = `${cid}|${dn}`;
    if (!reqCache.has(k)) reqCache.set(k, await requiredMap(client, tenantId, cid, dn));
    return reqCache.get(k);
  };

  // En orden de entrada (los ya planificados cuentan con su break; los pendientes, trabajando) y después
  // pulido: cada uno vuelve a elegir viendo a todos (planBreaks)
  const reqs = new Map();
  for (const it of items) reqs.set(it, [await reqFor(it.campaignId, dayName), await reqFor(it.campaignId, nextName)]);
  planBreaks(items, [...neighbors, ...items], it => reqs.get(it));
  const ready = items.filter(i => i.breakStart);
  if (ready.length) {
    await client.query(
      `INSERT INTO breaks (user_id, tenant_id, break_start, break_end, lunch_mins,
                           planned, planned_date, plan_start, plan_end)
       SELECT x.uid::uuid, $1, x.bs::time, x.be::time, x.lm, true, $2::date, x.ps::time, x.pe::time
       FROM unnest($3::text[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[])
            AS x(uid, bs, be, lm, ps, pe)`,
      [tenantId, dateISO, ready.map(i => i.userId), ready.map(i => i.breakStart),
       ready.map(i => m2t(t2m(i.breakStart) + i.lunchMins)), ready.map(i => i.lunchMins),
       ready.map(i => i.start), ready.map(i => i.end)]);
  }
  return ready.length;
};

// Datos del evento 'break:assigned' a partir de una fila de la tabla breaks
const breakEvent = row => ({
  sessionId: row.session_id, userId: row.user_id,
  breakStart: row.break_start.slice(0, 5), breakEnd: row.break_end.slice(0, 5),
  lunchMins: row.lunch_mins,
});

const emitAssigned = (io, tenantId, ev) => io?.to(tenantId).emit('break:assigned', ev);

// Sala de los supervisores de un tenant (los avisos con nombres de otros asesores van solo ahí)
const supervisorsRoom = tenantId => `${tenantId}:supervisores`;

// Guarda un aviso para los supervisores del tenant (dentro de la misma transacción que lo generó)
const saveAlert = async (client, tenantId, alert) => {
  await client.query('INSERT INTO alerts (id, tenant_id, data, created_at) VALUES ($1,$2,$3,$4)',
    [alert.id, tenantId, alert, alert.timestamp]);
  return alert;
};

// Alerta para el supervisor cuando el cierre de una o más sesiones movió breaks de otros (queda guardada).
// reason: 'logout' (cerró el asesor), 'supervisor' (la cerró un supervisor) o 'auto' (vencida).
// Devuelve null si no cambió ningún break.
const reassignmentAlert = async (client, { tenantId, reason, leavingUserIds, changed }) => {
  if (!changed.length) return null;
  const ids = [...new Set([...leavingUserIds, ...changed.map(c => c.userId)])];
  const { rows } = await client.query('SELECT id, name FROM users WHERE id = ANY($1::uuid[])', [ids]);
  const nameOf = new Map(rows.map(r => [r.id, r.name]));
  return saveAlert(client, tenantId, {
    id: crypto.randomUUID(), type: 'reassignment', reason, timestamp: new Date().toISOString(),
    leaving: leavingUserIds.map(id => nameOf.get(id) || 'Asesor').join(', '),
    changed: changed.map(c => ({ name: nameOf.get(c.userId) || 'Asesor', breakStart: c.breakStart, breakEnd: c.breakEnd })),
  });
};

// Alerta para el supervisor: el asesor entró cuando ya había pasado toda su ventana de almuerzo (queda guardada)
const missedAlert = async (client, tenantId, out) => {
  const { rows: [u] } = await client.query('SELECT name FROM users WHERE id=$1', [out.userId]);
  return saveAlert(client, tenantId, {
    id: crypto.randomUUID(), type: 'missed', timestamp: new Date().toISOString(),
    name: u?.name || 'Asesor', start: out.start, end: out.end,
  });
};

const emitReassigned = (io, tenantId, alert) => alert && io?.to(supervisorsRoom(tenantId)).emit('breaks:reassigned', alert);

module.exports = {
  assignForSession, reassignPending, planDay, activeSessionsOf, expectedOf, withEstimates, REASSIGN_LEAD_MINS, requiredMap,
  breakEvent, emitAssigned, lock, advisoryLock,
  supervisorsRoom, reassignmentAlert, emitReassigned, breakAlreadyStarted, relativeTo, missedAlert, nowOn, saveAlert,
};
