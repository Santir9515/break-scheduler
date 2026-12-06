// Pruebas de las utilidades de horario (sin base de datos)
const test = require('node:test');
const assert = require('node:assert/strict');
const { t2m, m2t, lunchFor, dayNameOf, addDays, isValidTime } = require('../../src/lib/time');

test('t2m y m2t convierten y dan la vuelta a las 24 h', () => {
  assert.equal(t2m('08:30'), 510);
  assert.equal(t2m('08:30:00'), 510);
  assert.equal(t2m(null), 0);
  assert.equal(m2t(510), '08:30');
  assert.equal(m2t(1440 + 30), '00:30');
  assert.equal(m2t(-30), '23:30');
});

test('lunchFor: 5 minutos por hora completa, también cruzando medianoche', () => {
  assert.equal(lunchFor('08:00', '17:00'), 45);
  assert.equal(lunchFor('08:00', '12:59'), 20);
  assert.equal(lunchFor('22:00', '06:00'), 40);
  assert.equal(lunchFor('18:00', '00:00'), 30);
});

test('dayNameOf y addDays no dependen de la zona horaria', () => {
  assert.equal(dayNameOf('2026-12-06'), 'domingo');
  assert.equal(dayNameOf('2026-12-07'), 'lunes');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('isValidTime acepta HH:MM y HH:MM:SS', () => {
  for (const ok of ['00:00', '23:59', '08:30:00']) assert.ok(isValidTime(ok), ok);
  for (const bad of ['24:00', '8:30', '08:60', '', null, 'abc']) assert.ok(!isValidTime(bad), String(bad));
});
