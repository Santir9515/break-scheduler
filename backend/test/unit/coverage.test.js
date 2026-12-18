// Cobertura proyectada y cupos para el supervisor (banda del cliente 90%–110%)
const test = require('node:test');
const assert = require('node:assert/strict');
const { cuposFor, upcomingCoverage, coverageAlerts, worth } = require('../../src/lib/coverage');
const { dayNameOf, addDays } = require('../../src/lib/time');

test('cuposFor: entre 100% y 110% no hay nada que hacer', () => {
  assert.equal(cuposFor(50, 50), null);
  assert.equal(cuposFor(50, 55), null);   // 110% justo
  assert.equal(cuposFor(0, 10), null);    // sin requerido
});

test('cuposFor: debajo del 100% dice cuántos faltan y cuántos para salir de la penalidad', () => {
  assert.deepEqual(cuposFor(50, 48), { kind: 'deficit', add: 2, addToBand: 0 });  // 96%: no penaliza
  assert.deepEqual(cuposFor(50, 40), { kind: 'deficit', add: 10, addToBand: 5 }); // 80%: con 45 llega al 90%
  assert.deepEqual(cuposFor(15, 12), { kind: 'deficit', add: 3, addToBand: 2 });  // 90% de 15 = 13,5 → 14
});

test('cuposFor: encima del 110% dice el mínimo para no penalizar y el máximo sin bajar del 100%', () => {
  // 110% de 55 = 60,5: con 61 sigue penalizando, se permiten 60 (antes se redondeaba para arriba)
  assert.deepEqual(cuposFor(55, 61), { kind: 'exceso', removeToBand: 1, removeMax: 6 });
  assert.deepEqual(cuposFor(50, 70), { kind: 'exceso', removeToBand: 15, removeMax: 20 });
});

test('worth: avisa la primera vez, si cambia de tipo o si empeora; no si mejora', () => {
  const d = (add) => ({ kind: 'deficit', add, addToBand: 0 });
  assert.equal(worth(null, d(2)), true);
  assert.equal(worth(d(2), d(3)), true);
  assert.equal(worth(d(3), d(2)), false);
  assert.equal(worth(d(2), { kind: 'exceso', removeToBand: 1, removeMax: 3 }), true);
});

// Base simulada: sesiones activas, jornadas de la semana tipo, requerido y avisos guardados
const D = '2026-12-08'; // martes
const fake = ({ sessions = [], schedules = {}, required = {}, alerts = [] }) => {
  const saved = [];
  return {
    saved,
    query: async (sql, params = []) => {
      if (/FROM sessions s\s+JOIN users/.test(sql)) return { rows: sessions };
      if (/SELECT DISTINCT user_id, day_date FROM sessions/.test(sql)) return { rows: sessions.map(s => ({ user_id: s.user_id, day_date: s.day_date })) };
      if (/FROM users u JOIN weekly_schedules/.test(sql)) {
        return { rows: (schedules[params[1]] || []).map(([id, st, e]) => ({ id, campaign_id: null, start_time: `${st}:00`, end_time: `${e}:00` })) };
      }
      if (/SELECT user_id, break_start, plan_start FROM breaks/.test(sql)) return { rows: [] };
      if (/FROM required_intervals/.test(sql)) return { rows: Object.entries(required[params[1]] || {}).map(([iv, r]) => ({ iv, required: r })) };
      if (/data->>'type'='coverage'/.test(sql)) return { rows: alerts.filter(a => a.key === params[1]).slice(-1).map(a => ({ data: a })) };
      if (/INSERT INTO alerts/.test(sql)) { saved.push(params[2]); return { rows: [] }; }
      throw new Error(`consulta no simulada: ${sql}`);
    },
  };
};
const ses = (id, start, end, breakStart = null) => ({
  id, user_id: id, day_date: D, actual_start: `${start}:00`, actual_end: `${end}:00`, lunch_mins: 30,
  login_time: new Date(), campaign_id: null, break_start: breakStart ? `${breakStart}:00` : null, break_id: null,
});

test('upcomingCoverage: próximas 2 horas con logueados, breaks y los que todavía no entraron', async () => {
  // 10:10. Logueados a y b (b en break 10:30–11:00); c entra 11:00 y todavía no se logueó; requerido 2
  const req = Object.fromEntries(['10:00', '10:30', '11:00', '11:30', '12:00'].map(iv => [iv, 2]));
  const c = fake({
    sessions: [ses('a', '08:00', '14:00'), ses('b', '08:00', '14:00', '10:30')],
    schedules: { martes: [['c', '11:00', '17:00']] },
    required: { martes: req },
  });
  const [camp] = await upcomingCoverage(c, 't1', D, 610);
  assert.deepEqual(camp.intervals.map(i => [i.interval, i.projected, i.cupos?.kind || 'ok']),
    [['10:00', 2, 'ok'], ['10:30', 1, 'deficit'], ['11:00', 3, 'exceso'], ['11:30', 3, 'exceso'], ['12:00', 3, 'exceso']]);
  assert.equal(camp.intervals[0].current, true);
  assert.deepEqual(camp.intervals[1].cupos, { kind: 'deficit', add: 1, addToBand: 1 });
  assert.deepEqual(camp.intervals[2].cupos, { kind: 'exceso', removeToBand: 1, removeMax: 1 });
});

test('upcomingCoverage: si alguien no entra a su hora deja de contar (ingresos)', async () => {
  // c tenía que entrar 10:00 y son las 10:10: ya no se lo cuenta en los intervalos que vienen
  const c = fake({
    sessions: [ses('a', '08:00', '14:00')],
    schedules: { martes: [['c', '10:00', '16:00']] },
    required: { martes: { '10:30': 2 } },
  });
  const [camp] = await upcomingCoverage(c, 't1', D, 610);
  assert.equal(camp.intervals.find(i => i.interval === '10:30').projected, 1);
});

test('upcomingCoverage: pasada la medianoche usa el requerido del día siguiente', async () => {
  const c = fake({
    sessions: [ses('n', '22:00', '06:00')],
    required: { martes: { '23:30': 1 }, [dayNameOf(addDays(D, 1))]: { '00:00': 3 } },
  });
  const [camp] = await upcomingCoverage(c, 't1', D, 23 * 60 + 40);
  const mid = camp.intervals.find(i => i.interval === '00:00');
  assert.deepEqual([mid.date, mid.required, mid.projected, mid.cupos.kind], [addDays(D, 1), 3, 1, 'deficit']);
});

test('coverageAlerts: guarda los nuevos y no repite si no empeoró', async () => {
  const iv = (interval, projected) => ({ date: D, interval, required: 2, projected, pct: projected * 50, cupos: cuposFor(2, projected) });
  const prev = { type: 'coverage', key: `-|${D}|10:30`, cupos: cuposFor(2, 1) };
  const c = fake({ alerts: [prev] });
  const out = await coverageAlerts(c, 't1', [{ campaignId: null, intervals: [iv('10:00', 2), iv('10:30', 1), iv('11:00', 4)] }]);
  // 10:00 está bien, 10:30 sigue igual (ya avisado), 11:00 es nuevo (exceso)
  assert.deepEqual(out.map(a => [a.interval, a.cupos.kind]), [['11:00', 'exceso']]);
  assert.equal(c.saved.length, 1);
});
