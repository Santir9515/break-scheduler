// Pruebas del servicio de breaks con la base simulada: sesiones de días vecinos
const test = require('node:test');
const assert = require('node:assert/strict');
const { activeSessionsOf, relativeTo, assignForSession, planDay, expectedOf, reassignPending, withEstimates } = require('../../src/lib/breakService');
const { todayISO, addDays, dayNameOf } = require('../../src/lib/time');

// Fechas relativas a hoy: las sesiones "de mañana" todavía no empezaron, así la hora real no influye
const D = n => addDays(todayISO(), n);

const row = (id, user, day, start, end, breakStart = null) => ({
  id, user_id: user, day_date: day, actual_start: `${start}:00`, actual_end: `${end}:00`, lunch_mins: 40,
  login_time: new Date(), campaign_id: null, break_start: breakStart ? `${breakStart}:00` : null, break_id: null,
});

// Cliente simulado: responde según la consulta y guarda lo que se le pidió.
// schedules: jornadas de la semana tipo por día ({ jueves: [[userId, inicio, fin]] }); planned: breaks
// planificados por fecha ({ fecha: [[userId, inicioJornada, break]] })
const fakeClient = (sessions, { schedules = {}, planned = {} } = {}) => {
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
      if (/SELECT DISTINCT user_id, day_date FROM sessions/.test(sql)) {
        const [, from, to] = params;
        return { rows: sessions.filter(s => s.day_date >= from && s.day_date <= to).map(s => ({ user_id: s.user_id, day_date: s.day_date })) };
      }
      if (/FROM users u JOIN weekly_schedules/.test(sql)) {
        return { rows: (schedules[params[1]] || []).map(([id, st, e]) => ({ id, campaign_id: null, start_time: `${st}:00`, end_time: `${e}:00` })) };
      }
      if (/SELECT user_id, break_start, plan_start FROM breaks/.test(sql)) {
        return { rows: (planned[params[1]] || []).map(([uid, ps, bs]) => ({ user_id: uid, plan_start: `${ps}:00`, break_start: `${bs}:00` })) };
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

// Los que todavía no entraron cuentan al asignar y reasignar (caso del miércoles 16/12/2026: cuando se iba
// el nocturno a las 06:00, los breaks de la mañana se corrían a las 07:30 porque nadie más estaba logueado)

test('expectedOf: jornadas que todavía no empezaron, de asesores sin sesión ese día, con su break planificado', async () => {
  // martes 8/12 a las 10:00
  const c = fakeClient([row('s', 'f', '2026-12-08', '14:00', '20:00')], {
    schedules: {
      lunes: [['n', '22:00', '06:00']],                                    // empezó ayer: no
      martes: [['c', '08:00', '14:00'], ['e', '11:00', '17:00'], ['f', '14:00', '20:00']],
      miércoles: [['m', '00:00', '06:00']],                                // mañana: sí
    },
    planned: { '2026-12-08': [['e', '11:00', '13:30']] },
  });
  const out = await expectedOf(c, 't1', '2026-12-08', '2026-12-08', 600);
  // c ya tendría que haber entrado (ausente); f ya tiene sesión
  assert.deepEqual(out.map(x => [x.userId, x.dayDate, x.breakStart]),
    [['e', '2026-12-08', '13:30'], ['m', '2026-12-09', null]]);
});

test('assignForSession: cuenta a los que todavía no entraron, con su break planificado', async () => {
  // requerido 1. "me" y "b" entran 06:00; "b" sale a break 10:00. "c" entra 08:00 (todavía no se logueó).
  // Sin contar a "c", de 07:30 a 09:30 da todo igual y el break iría al primero (07:30), cuando solo queda
  // "b". Con "c" presente desde las 08:00, ahí sobra gente: 08:00.
  const sessions = [row('b', 'b', D(1), '06:00', '12:00', '10:00'), row('me', 'me', D(1), '06:00', '12:00')];
  const day = dayNameOf(D(1));
  let c = fakeClient(sessions, { schedules: { [day]: [['c', '08:00', '14:00']] } });
  assert.equal((await assignForSession(c, 't1', 'me')).row.break_start, '08:00:00');
});

test('withEstimates: estima el break de los que no entraron y conserva el planificado si no hay uno mejor', async () => {
  // requerido 1. "a" (06–12) sale a break a las 10:00. "c" (08–14, almuerzo 30) todavía no entró: puede
  // salir de 09:30 a 11:00; a las 10:00 y 10:30 solo quedaría "me" (margen 0); a las 09:30 y 11:00, margen 1.
  const day = dayNameOf(D(1));
  const sessions = [row('a', 'a', D(1), '06:00', '12:00', '10:00'), row('me', 'me', D(1), '06:00', '12:00')];
  const run = async planned => {
    const c = fakeClient(sessions, { schedules: { [day]: [['c', '08:00', '14:00']] }, planned });
    const active = await activeSessionsOf(c, 't1', D(1));
    const exp = await withEstimates(c, 't1', active, await expectedOf(c, 't1', D(1)));
    return exp.map(x => x.breakStart);
  };
  assert.deepEqual(await run({}), ['09:30']);                               // sin plan: el primero con margen
  assert.deepEqual(await run({ [D(1)]: [['c', '08:00', '11:00']] }), ['11:00']); // empate: queda el planificado
  assert.deepEqual(await run({ [D(1)]: [['c', '08:00', '10:00']] }), ['09:30']); // peor: se corrige
});

test('assignForSession: no elige el horario en el que va a salir a break uno que todavía no entró', async () => {
  // requerido 1. "b" (06–12) sale a las 07:30. "c" (07:30–10:30, almuerzo 15) todavía no entró: su
  // turno es corto y su break queda a las 09:00. Contándolo trabajando todo el turno, "me" iría a las
  // 08:30 (09:00 parece cubierto); con su break estimado, 08:30 y 09:00 dejan a uno solo: 09:30.
  const c = fakeClient([row('b', 'b', D(1), '06:00', '12:00', '07:30'), row('me', 'me', D(1), '06:00', '12:00')],
    { schedules: { [dayNameOf(D(1))]: [['c', '07:30', '10:30']] } });
  assert.equal((await assignForSession(c, 't1', 'me')).row.break_start, '09:30:00');
});

test('reassignPending: al irse el nocturno no amontona los breaks al principio de la mañana', async () => {
  // requerido 1. Ya se fue el nocturno de 00:00–06:00. "a" (06–12) tiene planificado 09:00 y "c" (07–13),
  // que todavía no entró, 10:00. Contando a "c", 09:00 está cubierto: no se mueve. Antes, sin "c", parecía
  // que no había nadie más y el break saltaba a las 07:30.
  const c = fakeClient([row('a', 'a', D(1), '06:00', '12:00', '09:00')], {
    schedules: { [dayNameOf(D(1))]: [['c', '07:00', '13:00']] }, planned: { [D(1)]: [['c', '07:00', '10:00']] },
  });
  assert.deepEqual(await reassignPending(c, 't1', D(1)), []);
});

test('reassignPending: mueve el break si el horario nuevo es mejor', async () => {
  // "a" tiene 07:30 y a esa hora no queda nadie (requerido 1); desde las 08:00 está "c": pasa a 08:00
  const c = fakeClient([row('a', 'a', D(1), '06:00', '12:00', '07:30')], {
    schedules: { [dayNameOf(D(1))]: [['c', '08:00', '14:00']] },
  });
  const changed = await reassignPending(c, 't1', D(1));
  assert.deepEqual(changed.map(x => [x.userId, x.breakStart]), [['a', '08:00']]);
});

test('reassignPending: no mueve un break que empieza en menos de 2 horas', async () => {
  // "a" (06–14) tiene 09:30 y a esa hora no queda nadie (requerido 1); "c" llega a las 10:00 el miércoles 9/12
  const c = () => fakeClient([row('a', 'a', '2026-12-09', '06:00', '14:00', '09:30')], {
    schedules: { 'miércoles': [['c', '10:00', '16:00']] },
  });
  assert.deepEqual(await reassignPending(c(), 't1', '2026-12-09', '2026-12-09', 7 * 60 + 40), []); // 07:40
  const changed = await reassignPending(c(), 't1', '2026-12-09', '2026-12-09', 7 * 60 + 20);      // 07:20
  assert.deepEqual(changed.map(x => [x.userId, x.breakStart]), [['a', '10:00']]);
});

// Cliente simulado para planDay: jornadas por día de la semana y breaks ya planificados por fecha
const planClient = (schedules, plannedByDate = {}, required = null) => {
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
        if (required) return { rows: Object.entries(required).map(([iv, r]) => ({ iv, required: r })) };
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

test('planDay: pule el plan (el que elige primero se corre si deja faltante a uno con un solo horario)', async () => {
  // requerido 2 hasta las 11:30 y 1 después. "b" (08:00–11:30) solo puede salir a las 09:30: "a" no se queda ahí
  const { INTERVALS } = require('../../src/lib/breakAlgo');
  const required = Object.fromEntries(INTERVALS.filter(i => i >= '08:00' && i < '17:00').map(i => [i, i < '11:30' ? 2 : 1]));
  const c = planClient({ martes: [['a', '08:00', '14:00'], ['b', '08:00', '11:30'], ['c', '08:00', '17:00']] }, {}, required);
  await planDay(c, 't1', PLAN);
  assert.equal(c.inserted().b, '09:30');
  assert.notEqual(c.inserted().a, '09:30');
});
