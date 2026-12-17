// Pruebas del servicio de breaks con la base simulada: sesiones de días vecinos
const test = require('node:test');
const assert = require('node:assert/strict');
const { activeSessionsOf, relativeTo, assignForSession, planDay } = require('../../src/lib/breakService');
const { todayISO, addDays, dayNameOf } = require('../../src/lib/time');

// Fechas relativas a hoy: las sesiones "de mañana" todavía no empezaron, así la hora real no influye
const D = n => addDays(todayISO(), n);

const row = (id, user, day, start, end, breakStart = null) => ({
  id, user_id: user, day_date: day, actual_start: `${start}:00`, actual_end: `${end}:00`, lunch_mins: 40,
  login_time: new Date(), campaign_id: null, break_start: breakStart ? `${breakStart}:00` : null, break_id: null,
});

// Cliente simulado: responde según la consulta y guarda lo que se le pidió
const fakeClient = sessions => {
  const calls = [];
  const missed = new Set();
  return {
    calls,
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] };
      if (/FROM sessions s\s+JOIN users/.test(sql)) {
        const [, from, to] = params;
        return { rows: sessions.filter(s => s.day_date >= from && s.day_date <= to) };
      }
      if (/SELECT id, day_date FROM sessions/.test(sql)) {
        const s = sessions.find(x => x.id === params[0]);
        return { rows: s ? [{ id: s.id, day_date: s.day_date }] : [] };
      }
      if (/FROM required_intervals/.test(sql)) {
        const all = Array.from({ length: 48 }, (_, i) => ({ iv: `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, required: 1 }));
        return { rows: all };
      }
      if (/UPDATE sessions SET break_missed_at/.test(sql)) {
        if (missed.has(params[0])) return { rowCount: 0, rows: [] };
        missed.add(params[0]); return { rowCount: 1, rows: [] };
      }
      if (/INSERT INTO breaks/.test(sql)) {
        const [sessionId, userId, , bs, be, lm] = params;
        return { rows: [{ session_id: sessionId, user_id: userId, break_start: `${bs}:00`, break_end: `${be}:00`, lunch_mins: lm }] };
      }
      throw new Error(`consulta no simulada: ${sql}`);
    },
  };
};

test('activeSessionsOf: trae la fecha y los días vecinos, con su fecha', async () => {
  const c = fakeClient([
    row('y', 'n', '2026-12-05', '22:00', '06:00'), row('t', 'd', '2026-12-06', '06:00', '14:00'),
    row('m', 'x', '2026-12-07', '05:00', '13:00'), row('old', 'o', '2026-12-03', '08:00', '17:00'),
  ]);
  const all = await activeSessionsOf(c, 't1', '2026-12-06');
  assert.deepEqual(all.map(s => [s.sessionId, s.dayDate]), [['y', '2026-12-05'], ['t', '2026-12-06'], ['m', '2026-12-07']]);
});

test('relativeTo: ubica cada sesión en la línea de tiempo del asesor', () => {
  const all = [{ dayDate: '2026-12-05' }, { dayDate: '2026-12-06' }, { dayDate: '2026-12-07' }];
  assert.deepEqual(relativeTo(all, { dayDate: '2026-12-06' }).map(s => s.offset), [-1440, 0, 1440]);
});

test('assignForSession: cuenta al nocturno de ayer que sigue trabajando a la madrugada', async () => {
  // requerido 1 todo el día; "me" entra 03:00. El nocturno de ayer cubre hasta las 06:00 y "d" desde las 06:00:
  // cualquier horario está cubierto, gana el primero (04:30). Sin contar al de ayer, antes de las 06:00 no
  // habría nadie y el break se iría a las 06:00.
  const c = fakeClient([
    row('y', 'n', D(1), '22:00', '06:00', '01:00'),
    row('t', 'd', D(2), '06:00', '14:00', '10:00'),
    row('me', 'me', D(2), '03:00', '11:00'),
  ]);
  const out = await assignForSession(c, 't1', 'me');
  assert.equal(out.row.break_start, '04:30:00');
  const req = c.calls.filter(x => /FROM required_intervals/.test(x.sql)).map(x => x.params[1]);
  assert.deepEqual(req, [dayNameOf(D(2)), dayNameOf(D(3))], 'requerido del día del turno y del siguiente');
});

test('assignForSession: si ya pasó toda la ventana de almuerzo no asigna, marca la sesión y avisa una vez', async () => {
  // turno de ayer 08:00–17:00: hoy ya pasó todo; antes se asignaba un horario vencido
  const c = fakeClient([row('me', 'me', D(-1), '08:00', '17:00')]);
  const out = await assignForSession(c, 't1', 'me');
  assert.deepEqual({ missed: out.missed, firstTime: out.firstTime }, { missed: true, firstTime: true });
  assert.ok(!c.calls.some(x => /INSERT INTO breaks/.test(x.sql)), 'no guarda ningún break');
  const again = await assignForSession(c, 't1', 'me');
  assert.equal(again.firstTime, false, 'la segunda vez no vuelve a avisar');
});

test('assignForSession: un supervisor que reasigna sin horario posible conserva el break que había', async () => {
  const c = fakeClient([row('me', 'me', D(-1), '08:00', '17:00', '12:00')]);
  const out = await assignForSession(c, 't1', 'me', { force: true });
  assert.deepEqual({ missed: out.missed, kept: out.kept }, { missed: true, kept: true });
  assert.ok(!c.calls.some(x => /INSERT INTO breaks|break_missed_at/.test(x.sql)));
});

// Cliente simulado para planDay: jornadas por día de la semana y breaks ya planificados por fecha
const planClient = (schedules, plannedByDate = {}) => {
  const calls = [];
  let inserted = null;
  return {
    calls, inserted: () => inserted,
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (/pg_advisory_xact_lock|DELETE FROM breaks/.test(sql)) return { rows: [] };
      if (/FROM users u JOIN weekly_schedules/.test(sql)) {
        return { rows: (schedules[params[1]] || []).map(([id, s, e]) => ({ id, campaign_id: null, start_time: `${s}:00`, end_time: `${e}:00` })) };
      }
      if (/SELECT user_id, break_start, plan_start FROM breaks/.test(sql)) {
        return { rows: (plannedByDate[params[1]] || []).map(([uid, ps, bs]) => ({ user_id: uid, plan_start: `${ps}:00`, break_start: `${bs}:00` })) };
      }
      if (/FROM required_intervals/.test(sql)) {
        return { rows: Array.from({ length: 48 }, (_, i) => ({ iv: `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, required: 1 })) };
      }
      if (/INSERT INTO breaks/.test(sql)) {
        const [, , uids, bss] = params;
        inserted = Object.fromEntries(uids.map((u, i) => [u, bss[i]]));
        return { rows: [] };
      }
      throw new Error(`consulta no simulada: ${sql}`);
    },
  };
};

// Martes 8/12/2026: el lunes a la noche hay un nocturno 22–06
const PLAN = '2026-12-08';

test('planDay: el nocturno de la noche anterior cubre la madrugada del plan', async () => {
  // requerido 1 todo el día; "me" entra 03:00 y "d" 06:00. El nocturno del lunes cubre hasta las 06:00:
  // todo está cubierto y gana el primero (04:30). Antes no se lo contaba y el break se iba a las 06:00.
  const c = planClient({
    lunes: [['n', '22:00', '06:00']],
    martes: [['me', '03:00', '11:00'], ['d', '06:00', '14:00']],
  });
  await planDay(c, 't1', PLAN);
  assert.equal(c.inserted().me, '04:30');
});

test('planDay: el nocturno de la noche anterior cuenta con el break que ya tiene planificado', async () => {
  // el nocturno está en break 04:30–05:10: a esa hora no cubre, el de "me" pasa a las 05:30
  const c = planClient({
    lunes: [['n', '22:00', '06:00']],
    martes: [['me', '03:00', '11:00'], ['d', '06:00', '14:00']],
  }, { '2026-12-07': [['n', '22:00', '04:30']] });
  await planDay(c, 't1', PLAN);
  assert.equal(c.inserted().me, '05:30');
});

test('planDay: un nocturno del día planificado usa el requerido del día siguiente después de medianoche', async () => {
  const c = planClient({ martes: [['me', '22:00', '06:00']], miércoles: [['x', '01:00', '09:00']] });
  await planDay(c, 't1', PLAN);
  const req = c.calls.filter(x => /FROM required_intervals/.test(x.sql)).map(x => x.params[1]);
  assert.deepEqual(req, ['martes', 'miércoles']);
  // pide jornadas del día anterior y del siguiente
  const days = c.calls.filter(x => /weekly_schedules/.test(x.sql)).map(x => x.params[1]);
  assert.deepEqual(days, ['martes', 'lunes', 'miércoles']);
  assert.ok(c.inserted().me, 'planifica su break');
});
