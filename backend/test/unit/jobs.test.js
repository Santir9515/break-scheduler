// Pruebas del cierre automático de sesiones vencidas
const test = require('node:test');
const assert = require('node:assert/strict');
const { isExpired } = require('../../src/jobs/autoAssign');
const { t2m } = require('../../src/lib/time');

const TODAY = '2026-12-06', YESTERDAY = '2026-12-05', BEFORE = '2026-12-04';
const sess = (day_date, start, end) => ({ day_date, actual_start: `${start}:00`, actual_end: `${end}:00` });

test('turno diurno: vence 30 minutos después del fin', () => {
  assert.equal(isExpired(sess(TODAY, '08:00', '17:00'), TODAY, t2m('17:29')), false);
  assert.equal(isExpired(sess(TODAY, '08:00', '17:00'), TODAY, t2m('17:30')), true);
});

test('turno diurno de ayer: vencido', () => {
  assert.equal(isExpired(sess(YESTERDAY, '08:00', '17:00'), TODAY, t2m('00:10')), true);
});

test('turno nocturno: sigue activo después de medianoche hasta fin + 30', () => {
  assert.equal(isExpired(sess(TODAY, '22:00', '06:00'), TODAY, t2m('23:50')), false);
  assert.equal(isExpired(sess(YESTERDAY, '22:00', '06:00'), TODAY, t2m('06:29')), false);
  assert.equal(isExpired(sess(YESTERDAY, '22:00', '06:00'), TODAY, t2m('06:30')), true);
});

test('cualquier sesión de hace dos días o más: vencida', () => {
  assert.equal(isExpired(sess(BEFORE, '22:00', '06:00'), TODAY, t2m('00:00')), true);
});
