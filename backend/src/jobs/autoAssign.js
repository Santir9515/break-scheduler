// Job periódico: (1) cierra sesiones vencidas/olvidadas, (2) asigna breaks pendientes.
const { query, withTx } = require('../db');
const config = require('../config');
const { todayISO, addDays, nowMins, t2m } = require('../lib/time');
const { assignForSession, reassignPending, breakEvent, emitAssigned, reassignmentAlert, emitReassigned, missedAlert, supervisorsRoom } = require('../lib/breakService');
const { upcomingCoverage, coverageAlerts } = require('../lib/coverage');

let running = false;

// ¿Terminó ya el turno de esta sesión (con 30 min de gracia)?
const isExpired = (s, today, nm) => {
  const sm = t2m(s.actual_start);
  const em = t2m(s.actual_end);
  const overnight = em <= sm;
  const dayAge = Math.round((Date.parse(today) - Date.parse(s.day_date)) / 86400000);
  if (dayAge > 1) return true;
  if (dayAge === 1) return !overnight || nm >= em + 30;
  return !overnight && nm >= em + 30;
};

async function closeStale(io) {
  const today = todayISO();
  const nm = nowMins();
  const { rows } = await query(
    `SELECT id, tenant_id, user_id, day_date, actual_start, actual_end FROM sessions
     WHERE active = true AND day_date <= $1`, [today]);
  const stale = rows.filter(s => isExpired(s, today, nm));
  if (!stale.length) return;
  await query(`UPDATE sessions SET active=false, logout_time=NOW() WHERE id = ANY($1::uuid[])`, [stale.map(s => s.id)]);
  const tenants = [...new Set(stale.map(s => s.tenant_id))];
  for (const t of tenants) {
    const leavingUserIds = stale.filter(s => s.tenant_id === t).map(s => s.user_id);
    const { changed, alert } = await withTx(async c => {
      const changed = await reassignPending(c, t, today);
      return { changed, alert: await reassignmentAlert(c, { tenantId: t, reason: 'auto', leavingUserIds, changed }) };
    });
    io?.to(t).emit('session:ended', { auto: true });
    changed.forEach(ev => emitAssigned(io, t, ev));
    emitReassigned(io, t, alert); // el supervisor se entera aunque nadie haya cerrado la sesión a mano
  }
  console.log(`[job] ${stale.length} sesión(es) vencida(s) cerradas`);
}

async function assignPending(io) {
  const today = todayISO();
  const { rows } = await query(
    `SELECT s.id, s.tenant_id FROM sessions s
     LEFT JOIN breaks b ON b.session_id = s.id
     WHERE s.active = true AND s.day_date >= $1 AND b.id IS NULL AND s.lunch_mins > 0
       AND s.break_missed_at IS NULL
       AND s.login_time <= NOW() - ($2 || ' minutes')::interval
     ORDER BY s.login_time`, [addDays(today, -1), String(config.assignDelayMins)]);
  for (const s of rows) {
    try {
      const out = await withTx(async c => {
        const r = await assignForSession(c, s.tenant_id, s.id, { force: false });
        if (r?.missed && r.firstTime) r.alert = await missedAlert(c, s.tenant_id, r);
        return r;
      });
      if (out?.created) emitAssigned(io, s.tenant_id, breakEvent(out.row));
      if (out?.alert) emitReassigned(io, s.tenant_id, out.alert); // ya pasó su ventana: aviso al supervisor
    } catch (e) { console.error('[job] error asignando', s.id, e.message); }
  }
  if (rows.length) console.log(`[job] ${rows.length} break(s) revisados/asignados`);
}

// Cobertura de las próximas 2 horas: se recalcula en cada vuelta (en horario de ingresos cambia si alguien
// no entra), se manda a los supervisores y se avisa lo que queda debajo del 100% o encima del 110%
async function coverageTick(io) {
  const { rows } = await query('SELECT id FROM tenants WHERE active = true');
  for (const { id } of rows) {
    try {
      const upcoming = await upcomingCoverage({ query }, id);
      if (!upcoming.length) continue;
      const alerts = await withTx(c => coverageAlerts(c, id, upcoming));
      io?.to(supervisorsRoom(id)).emit('coverage:upcoming', upcoming);
      alerts.forEach(a => emitReassigned(io, id, a));
    } catch (e) { console.error('[job] error de cobertura', id, e.message); }
  }
}

// Los avisos al supervisor se guardan 30 días
const ALERT_DAYS = 30;
const purgeAlerts = () => query(`DELETE FROM alerts WHERE created_at < NOW() - ($1 || ' days')::interval`, [String(ALERT_DAYS)]);

const start = io => {
  const tick = async () => {
    if (running) return;
    running = true;
    try { await closeStale(io); await assignPending(io); await coverageTick(io); await purgeAlerts(); }
    catch (e) { console.error('[job] error:', e); }
    finally { running = false; }
  };
  const h = setInterval(tick, 60_000);
  setTimeout(tick, 5_000);
  return () => clearInterval(h);
};

module.exports = { start, isExpired };
