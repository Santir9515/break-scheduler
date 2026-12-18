// Pruebas del algoritmo de asignación de break (función pura)
const test = require('node:test');
const assert = require('node:assert/strict');
const { INTERVALS, coveredIdxs, activeAt, pickBreak } = require('../../src/lib/breakAlgo');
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

// Presentes (sin el propio asesor) en un minuto absoluto del día del asesor
const at = (others, hhmm, plusDays = 0) => activeAt(others, 'me', t2m(hhmm) + plusDays * 1440);

test('activeAt: cuenta presentes, descuenta el break y excluye al propio asesor', () => {
  const o = [shift('a', '08:00', '17:00', '12:00'), shift('b', '08:00', '17:00'), shift('me', '08:00', '17:00')];
  assert.equal(at(o, '07:30'), 0);
  assert.equal(at(o, '08:00'), 2);
  assert.equal(at(o, '12:00'), 1);   // 'a' en break 12:00–12:45
  assert.equal(at(o, '12:30'), 1);
  assert.equal(at(o, '13:00'), 2);
  assert.equal(at(o, '17:00'), 0);   // el fin del turno no cuenta
});

test('activeAt: turno que cruza medianoche, con break después de las 00:00', () => {
  const o = [shift('n', '22:00', '06:00', '02:00', 40)];
  assert.equal(at(o, '21:30'), 0);
  assert.equal(at(o, '22:00'), 1);
  assert.equal(at(o, '00:00', 1), 1);
  assert.equal(at(o, '02:00', 1), 0);
  assert.equal(at(o, '02:30', 1), 0);
  assert.equal(at(o, '03:00', 1), 1);
  assert.equal(at(o, '05:30', 1), 1);
  assert.equal(at(o, '06:00', 1), 0);
  // y NO "en círculo": a las 05:00 del mismo día ese turno todavía no empezó
  assert.equal(at(o, '05:00'), 0);
});

test('activeAt: turnos de otros días según su offset', () => {
  const ayer = { ...shift('n', '22:00', '06:00'), offset: -1440 };
  const manana = { ...shift('m', '05:00', '13:00'), offset: 1440 };
  assert.equal(at([ayer], '05:30'), 1);         // el nocturno de ayer sigue hoy a la madrugada
  assert.equal(at([ayer], '06:00'), 0);
  assert.equal(at([ayer], '23:00'), 0);         // y no vuelve a la noche de hoy
  assert.equal(at([manana], '05:30'), 0);       // el de mañana no está hoy
  assert.equal(at([manana], '05:30', 1), 1);    // pero sí mañana a la madrugada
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

// ── Turnos que cruzan días (casos donde el cálculo anterior elegía otro horario) ──
const req1 = reqBetween('00:00', '24:00', 1);

test('pickBreak: cuenta el nocturno de ayer que sigue trabajando a la madrugada', () => {
  const others = [{ ...shift('n', '22:00', '06:00'), offset: -1440 }, shift('d', '06:00', '14:00')];
  // (el servicio antes ni siquiera traía las sesiones de ayer: eso lo cubre breakService.test.js)
  assert.equal(pickBreak('me', '03:00', '11:00', 40, others, req1), '04:30');
});

test('pickBreak: un nocturno de hoy no cuenta a la madrugada de hoy (no "en círculo")', () => {
  const others = [shift('n', '22:00', '06:00'), shift('d', '06:00', '14:00')];
  // antes el nocturno de hoy parecía presente a las 04:30 y el break iba ahí, dejando el intervalo vacío
  assert.equal(pickBreak('me', '03:00', '11:00', 40, others, req1), '06:00');
});

test('pickBreak: después de medianoche usa el requerido del día siguiente', () => {
  const hoy = reqBetween('00:00', '02:00', 1);   // madrugada del día del turno (ya pasó)
  const manana = {};                              // la madrugada siguiente no pide a nadie
  assert.equal(pickBreak('me', '22:00', '06:00', 40, [], hoy, manana), '23:30');
  assert.equal(pickBreak('me', '22:00', '06:00', 40, [], hoy), '02:00'); // sin el del día siguiente: el anterior
});

// ── "Ahora": nunca un break en el pasado ──
test('pickBreak: con notBefore no elige horarios que ya pasaron', () => {
  // 08:00–17:00, 45 min: ventana 09:30–14:45. A las 11:10 el primer horario posible es 11:30
  assert.equal(pickBreak('me', '08:00', '17:00', 45, [], {}, {}, t2m('11:10')), '11:30');
  assert.equal(pickBreak('me', '08:00', '17:00', 45, [], {}, {}, t2m('09:00')), '09:30');
});

test('pickBreak: si ya pasó toda la ventana devuelve null', () => {
  assert.equal(pickBreak('me', '08:00', '17:00', 45, [], {}, {}, t2m('16:42')), null);
  assert.equal(pickBreak('me', '08:00', '17:00', 45, [], {}), '09:30'); // sin notBefore: como siempre
});

test('pickBreak: turno corto, el horario centrado ya pasó', () => {
  assert.equal(pickBreak('me', '08:00', '11:00', 15, [], {}, {}, t2m('10:00')), null);
  assert.equal(pickBreak('me', '08:00', '11:00', 15, [], {}, {}, t2m('09:00')), '09:30');
});

test('pickBreak: turno nocturno, "ahora" después de medianoche', () => {
  // 22:00–06:00 visto a la 01:10 del día siguiente (1440 + 70)
  assert.equal(pickBreak('me', '22:00', '06:00', 40, [], {}, {}, 1440 + t2m('01:10')), '01:30');
});


// ── Reparto equitativo: el break va a donde sobra más gente, no al primer horario sin faltante ──
test('pickBreak: entre dos horarios sin faltante elige el de más margen (no el más temprano)', () => {
  // 09:30–13:30, almuerzo 30: puede salir 11:00 o 11:30. 5 compañeros trabajando.
  // 11:00 pide 3 (sobran 2), 11:30 pide 1 (sobran 4): antes salía 11:00 por ser el primero.
  const others = Array.from({ length: 5 }, (_, k) => shift(`o${k}`, '09:00', '15:00'));
  assert.equal(pickBreak('me', '09:30', '13:30', 30, others, { '11:00': 3, '11:30': 1 }), '11:30');
});

test('pickBreak: planificando a un grupo con el mismo turno, los breaks se reparten parejo', () => {
  // 10 asesores 08:00–14:00 (almuerzo 30), requerido 5: la ventana tiene 6 horarios (09:30 a 12:00).
  // Antes se amontonaban en 09:30 hasta llegar al requerido; ahora no más de 2 por horario.
  const req = reqBetween('08:00', '14:00', 5);
  const team = Array.from({ length: 10 }, (_, k) => shift(`a${k}`, '08:00', '14:00', null, 30));
  for (const a of team) a.breakStart = pickBreak(a.userId, a.start, a.end, 30, team, req);
  const bySlot = {};
  for (const a of team) bySlot[a.breakStart] = (bySlot[a.breakStart] || 0) + 1;
  assert.equal(Object.keys(bySlot).length, 6, JSON.stringify(bySlot));
  assert.ok(Math.max(...Object.values(bySlot)) <= 2, JSON.stringify(bySlot));
  // y en ningún momento quedan menos trabajando que el requerido
  for (let t = t2m('08:00'); t < t2m('14:00'); t += 30) assert.ok(activeAt(team, null, t) >= 5, `faltante a las ${t}`);
});

test('pickBreak: con el mismo margen, va donde hay menos breaks', () => {
  // sin requerido no hay margen que comparar: desempata por los breaks ya puestos
  const others = [shift('a', '08:00', '17:00', '09:30', 30), shift('b', '08:00', '17:00', '09:30', 30)];
  assert.equal(pickBreak('me', '08:00', '17:00', 30, others, {}), '10:00');
});

test('onBreakAt: cuenta a los que están en break, sin el propio asesor', () => {
  const { onBreakAt } = require('../../src/lib/breakAlgo');
  const o = [shift('a', '08:00', '17:00', '12:00'), shift('b', '08:00', '17:00'), shift('me', '08:00', '17:00', '12:00')];
  assert.equal(onBreakAt(o, 'me', t2m('12:00')), 1);
  assert.equal(onBreakAt(o, 'me', t2m('13:00')), 0);
});

// ── Al reasignar se conserva el break que ya tiene salvo que haya uno estrictamente mejor ──
test('pickBreak con keep: en un empate conserva el horario que ya tenía', () => {
  // sin requerido ni otros, todos los horarios empatan: sin keep gana el primero (09:30)
  assert.equal(pickBreak('me', '08:00', '17:00', 30, [], {}), '09:30');
  assert.equal(pickBreak('me', '08:00', '17:00', 30, [], {}, {}, null, '12:00'), '12:00');
});

test('pickBreak con keep: lo cambia si hay un horario mejor, o si el suyo ya no es posible', () => {
  // a las 12:00 pide 1 y solo está "a": salir ahí deja faltante, se va a otro horario
  const others = [shift('a', '08:00', '17:00')];
  assert.equal(pickBreak('me', '08:00', '17:00', 30, others, { '12:00': 1 }, {}, null, '12:00'), '09:30');
  // el que tenía (10:00) ya pasó: elige desde "ahora" (11:00)
  assert.equal(pickBreak('me', '08:00', '17:00', 30, [], {}, {}, t2m('11:00'), '10:00'), '11:00');
});

// ── Plan con pulido: la pasada única no ve lo que eligen los que vienen después ──
test('planBreaks: el pulido corrige lo que una sola pasada deja con faltante', () => {
  const { planBreaks } = require('../../src/lib/breakAlgo');
  // requerido 2 hasta las 11:30 y 1 después. A (08–14) elige primero y va a las 09:30; B (08:00–11:30,
  // almuerzo 15) solo puede salir a las 09:30: los dos juntos dejan 1 trabajando. El pulido mueve a A.
  const req = Object.fromEntries(INTERVALS.filter(i => i >= '08:00' && i < '17:00').map(i => [i, i < '11:30' ? 2 : 1]));
  const team = () => [shift('a', '08:00', '14:00', null, 30), shift('b', '08:00', '11:30', null, 15), shift('c', '08:00', '17:00', null, 45)];
  const faltante = items => Object.entries(req).reduce((s, [k, r]) => s + Math.max(0, r - activeAt(items, null, t2m(k))), 0);

  const one = team(); planBreaks(one, one, () => [req, req], 0); // una sola pasada
  assert.deepEqual(one.map(x => x.breakStart), ['09:30', '09:30', '10:00']);
  assert.equal(faltante(one), 1);
  const pol = team(); planBreaks(pol, pol, () => [req, req]);
  assert.deepEqual(pol.map(x => x.breakStart), ['11:00', '09:30', '10:00']);
  assert.equal(faltante(pol), 0);
});

test('estimateBreaks: una pasada en orden; un break ya puesto solo cambia por uno estrictamente mejor', () => {
  const { estimateBreaks } = require('../../src/lib/breakAlgo');
  // requerido 1 todo el día. "x" trabaja de 06 a 14 sin break; "a" y "b" (08–14, almuerzo 30) no entraron.
  const req = Object.fromEntries(INTERVALS.map(i => [i, 1]));
  const pool = () => [shift('x', '06:00', '14:00', null, 30), shift('a', '08:00', '14:00', null, 30), shift('b', '08:00', '14:00', '11:00', 30)];
  const p1 = pool();
  estimateBreaks(p1.slice(1), p1, () => [req, req]);
  // "a" ve a "b" a las 11:00 y elige el primero con margen (09:30); "b" conserva 11:00 (empata con 10:00)
  assert.deepEqual(p1.slice(1).map(x => x.breakStart), ['09:30', '11:00']);
  assert.equal(p1[0].breakStart, null); // a los que ya están no los toca
});

test('planBreaks: sin almuerzo no asigna y termina aunque no se estabilice', () => {
  const { planBreaks } = require('../../src/lib/breakAlgo');
  const items = [shift('x', '08:00', '09:00', null, 0), shift('y', '08:00', '17:00', null, 45)];
  planBreaks(items, items, () => [{}, {}], 3);
  assert.equal(items[0].breakStart, null);
  assert.ok(items[1].breakStart);
});
