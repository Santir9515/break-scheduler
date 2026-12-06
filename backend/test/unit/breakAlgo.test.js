// Pruebas del algoritmo de asignación de break (función pura)
const test = require('node:test');
const assert = require('node:assert/strict');
const { INTERVALS, coveredIdxs, buildActiveMap, pickBreak } = require('../../src/lib/breakAlgo');
const { t2m } = require('../../src/lib/time');

const idx = hhmm => t2m(hhmm) / 30;
const shift = (userId, start, end, breakStart = null, lunchMins = 45) => ({ userId, start, end, lunchMins, breakStart });
// Requerido constante n entre desde y hasta (intervalos de media hora)
const reqBetween = (from, to, n) => Object.fromEntries(INTERVALS.filter(iv => iv >= from && iv < to).map(iv => [iv, n]));

test('coveredIdxs: intervalos que toca un break, con vuelta a medianoche', () => {
  assert.deepEqual(coveredIdxs(t2m('12:00'), 45), [idx('12:00'), idx('12:30')]);
  assert.deepEqual(coveredIdxs(t2m('12:15'), 30), [idx('12:00'), idx('12:30')]);
  assert.deepEqual(coveredIdxs(t2m('23:30'), 45), [idx('23:30'), 0]);
});

test('buildActiveMap: cuenta presentes, descuenta el break y excluye al propio asesor', () => {
  const a = buildActiveMap([shift('a', '08:00', '17:00', '12:00'), shift('b', '08:00', '17:00'), shift('me', '08:00', '17:00')], 'me');
  assert.equal(a[idx('07:30')], 0);
  assert.equal(a[idx('08:00')], 2);
  assert.equal(a[idx('12:00')], 1);   // 'a' en break 12:00–12:45
  assert.equal(a[idx('12:30')], 1);
  assert.equal(a[idx('13:00')], 2);
  assert.equal(a[idx('17:00')], 0);   // el fin del turno no cuenta
});

test('buildActiveMap: turno que cruza medianoche, con break después de las 00:00', () => {
  const a = buildActiveMap([shift('n', '22:00', '06:00', '02:00', 40)]);
  assert.equal(a[idx('21:30')], 0);
  assert.equal(a[idx('22:00')], 1);
  assert.equal(a[idx('00:00')], 1);
  assert.equal(a[idx('02:00')], 0);
  assert.equal(a[idx('02:30')], 0);
  assert.equal(a[idx('03:00')], 1);
  assert.equal(a[idx('05:30')], 1);
  assert.equal(a[idx('06:00')], 0);
});

test('pickBreak: sin almuerzo no asigna', () => {
  assert.equal(pickBreak('me', '08:00', '08:45', 0, [], {}), null);
});

test('pickBreak: respeta 90 minutos desde el inicio y antes del fin', () => {
  // sin requerido, todos los horarios empatan y toma el primero posible
  assert.equal(pickBreak('me', '08:00', '17:00', 45, [], {}), '09:30');
  for (let i = 0; i < 20; i++) {
    const others = Array.from({ length: i }, (_, k) => shift(`o${k}`, '08:00', '17:00', `1${k % 10}:00`));
    const bs = t2m(pickBreak('me', '08:00', '17:00', 45, others, reqBetween('08:00', '17:00', i)));
    assert.ok(bs >= t2m('09:30') && bs + 45 <= t2m('17:00') - 90, `break fuera de rango: ${bs}`);
  }
});

test('pickBreak: elige el horario donde sobra gente', () => {
  const others = [shift('a', '08:00', '17:00'), shift('b', '08:00', '17:00'), shift('c', '08:00', '17:00')];
  const req = { ...reqBetween('08:00', '17:00', 3), '12:00': 2, '12:30': 2 };
  assert.equal(pickBreak('me', '08:00', '17:00', 45, others, req), '12:00');
});

test('pickBreak: evita el horario donde otro ya está en break', () => {
  const others = [shift('a', '08:00', '17:00', '09:30'), shift('b', '08:00', '17:00')];
  const req = reqBetween('08:00', '17:00', 2);
  // 09:30–10:30 ya quedan con 1 de 2 requeridos: no debe sumarse ahí
  const bs = pickBreak('me', '08:00', '17:00', 45, others, req);
  assert.ok(!['09:30', '10:00'].includes(bs), bs);
});

test('pickBreak: turno corto queda centrado entre los márgenes', () => {
  assert.equal(pickBreak('me', '08:00', '11:00', 15, [], {}), '09:30');
});

test('pickBreak: turno nocturno, break después de medianoche', () => {
  const bs = pickBreak('me', '22:00', '06:00', 40, [], {});
  assert.equal(bs, '23:30');
  const req = { ...reqBetween('22:00', '24:00', 5) };
  // con requerido sólo antes de las 00:00 (y faltante), el mejor horario cae después de medianoche
  assert.ok(t2m(pickBreak('me', '22:00', '06:00', 40, [], req)) < t2m('06:00'));
});

// ── ¿El break ya empezó? (reasignación al cerrar una sesión) ──
const { breakAlreadyStarted } = require('../../src/lib/breakService');
const { t2m: m } = require('../../src/lib/time');
const T = '2026-12-06', Y = '2026-12-05', TOM = '2026-12-07';

test('breakAlreadyStarted: turno diurno de hoy', () => {
  const s = { start: '09:00', breakStart: '13:00' };
  assert.equal(breakAlreadyStarted(s, T, T, m('12:59')), false);
  assert.equal(breakAlreadyStarted(s, T, T, m('13:00')), true);
});

test('breakAlreadyStarted: turno nocturno, break después de medianoche, visto antes de medianoche', () => {
  // el caso que antes fallaba: a las 23:00 un break a la 01:30 parecía pasado
  assert.equal(breakAlreadyStarted({ start: '22:00', breakStart: '01:30' }, T, T, m('23:00')), false);
});

test('breakAlreadyStarted: turno nocturno de ayer, visto después de medianoche', () => {
  const s = { start: '22:00', breakStart: '00:30' };
  // antes se trataba como futuro (la sesión no era "de hoy") y se podía reasignar un break ya tomado
  assert.equal(breakAlreadyStarted(s, Y, T, m('02:00')), true);
  assert.equal(breakAlreadyStarted(s, Y, T, m('00:10')), false);
  assert.equal(breakAlreadyStarted({ start: '22:00', breakStart: '23:30' }, Y, T, m('00:10')), true);
  assert.equal(breakAlreadyStarted({ start: '22:00', breakStart: '03:00' }, Y, T, m('02:59')), false);
});

test('breakAlreadyStarted: sesión de una fecha futura todavía no empezó', () => {
  assert.equal(breakAlreadyStarted({ start: '09:00', breakStart: '09:30' }, TOM, T, m('23:00')), false);
});
