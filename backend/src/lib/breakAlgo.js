// Algoritmo de asignación de break (única fuente de verdad; el frontend ya no lo duplica)
const { t2m, m2t } = require('./time');

const INTERVALS = Array.from({ length: 48 }, (_, i) =>
  `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}`);

const coveredIdxs = (startM, durM) => {
  const r = [];
  for (let i = Math.floor(startM / 30); i < Math.ceil((startM + durM) / 30); i++) r.push(((i % 48) + 48) % 48);
  return r;
};

// Todo se mide en minutos absolutos desde las 00:00 del día del asesor al que se le busca break
// (puede pasar de 1440 si su turno cruza la medianoche). Cada otra sesión trae `offset`: 1440 × días de
// diferencia con ese día (-1440 = turno de ayer, +1440 = de mañana; sin offset, mismo día).
// Rango absoluto [inicio, fin) de una sesión y su break, corridos por su offset
const spanOf = s => {
  const off = s.offset || 0;
  const sm = t2m(s.start);
  let em = t2m(s.end);
  if (em <= sm) em += 1440;
  let bsm = s.breakStart ? t2m(s.breakStart) : null;
  if (bsm != null && bsm < sm) bsm += 1440; // break después de medianoche
  return { sm: sm + off, em: em + off, bsm: bsm != null ? bsm + off : null, bem: bsm != null ? bsm + off + s.lunchMins : null };
};

// Cuántos de los otros están trabajando (no en break) en el minuto absoluto t
const activeAt = (others, excludeUserId, t) => {
  let n = 0;
  for (const s of others) {
    if (s.userId === excludeUserId) continue;
    const { sm, em, bsm, bem } = spanOf(s);
    if (t < sm || t >= em) continue;
    if (bsm != null && bsm <= t && t < bem) continue;
    n++;
  }
  return n;
};

// Cuántos de los otros están en su break (dentro de su turno) en el minuto absoluto t
const onBreakAt = (others, excludeUserId, t) => {
  let n = 0;
  for (const s of others) {
    if (s.userId === excludeUserId) continue;
    const { bsm, bem } = spanOf(s);
    if (bsm != null && bsm <= t && t < bem) n++;
  }
  return n;
};

// others: [{ userId, start, end, lunchMins, breakStart|null, offset? }]
// reqMap: { "00:00": 4, ... } del día del turno; reqMapNext: el del día siguiente (para lo posterior a
// medianoche; si no se pasa, se usa el mismo). notBefore: minuto absoluto desde el que se puede
// empezar (el "ahora" del asesor; null = sin límite, como al planificar otro día).
// keep: el break que ya tiene ('HH:MM', al reasignar); si sigue siendo posible, solo se cambia por uno
// estrictamente mejor, así no se le mueve el horario al asesor por un empate.
// Devuelve 'HH:MM' o null (sin almuerzo, o ya pasó todo horario posible).
const pickBreak = (userId, start, end, lunchMins, others, reqMap, reqMapNext = reqMap, notBefore = null, keep = null) => {
  if (!lunchMins) return null;
  const sm = t2m(start);
  let em = t2m(end);
  if (em <= sm) em += 1440;
  let earliest = sm + 90;
  const latest = em - lunchMins - 90;

  if (earliest > latest) {
    // Turno corto: el break queda centrado entre los márgenes, si todavía no pasó
    const c = Math.max(sm + 90, Math.min(Math.round((sm + em - lunchMins) / 2 / 30) * 30, em - lunchMins - 90));
    return notBefore != null && c < notBefore ? null : m2t(c);
  }
  if (notBefore != null) {
    earliest = Math.max(earliest, Math.ceil(notBefore / 30) * 30);
    if (earliest > latest) return null; // la ventana de almuerzo ya pasó
  }

  const cache = new Map(); // presentes y en break por intervalo absoluto
  const countsAt = t => {
    if (!cache.has(t)) cache.set(t, { present: activeAt(others, userId, t), onBreak: onBreakAt(others, userId, t) });
    return cache.get(t);
  };
  // Criterio, en orden: (1) el menor faltante total contra el requerido; (2) el mayor margen en el peor
  // intervalo que toca el break (trabajando − requerido; los intervalos sin requerido no limitan), así los
  // breaks van a donde sobra más gente y se reparten en vez de amontonarse; (3) menos breaks ya puestos
  // en esos intervalos; (4) el más temprano.
  const slots = [];
  for (let slot = Math.ceil(earliest / 30) * 30; slot <= Math.floor(latest / 30) * 30; slot += 30) slots.push(slot);
  if (keep) {
    let k = t2m(keep);
    if (k < sm) k += 1440; // break después de medianoche
    if (k >= earliest && k <= latest) slots.unshift(k); // se evalúa primero: los empates lo conservan
  }
  let best = null;
  for (const slot of slots) {
    let deficit = 0, margin = Infinity, breaks = 0;
    for (let i = Math.floor(slot / 30); i < Math.ceil((slot + lunchMins) / 30); i++) {
      const t = i * 30;
      const req = (t >= 1440 ? reqMapNext : reqMap)[INTERVALS[((i % 48) + 48) % 48]] || 0;
      const { present, onBreak } = countsAt(t);
      breaks += onBreak;
      if (!req) continue;
      if (present < req) deficit += req - present;
      margin = Math.min(margin, present - req);
    }
    const better = !best
      || deficit < best.deficit
      || (deficit === best.deficit && (margin > best.margin
        || (margin === best.margin && breaks < best.breaks)));
    if (better) best = { slot, deficit, margin, breaks };
  }
  return m2t(best ? best.slot : Math.ceil(earliest / 30) * 30);
};

// Planifica los breaks de un grupo (items, que también deben estar en others) y los pule.
// Primero una pasada en orden: cada uno elige con los anteriores ya ubicados y los siguientes trabajando.
// Esa pasada no ve lo que eligen los que vienen después (por ejemplo, uno con un solo horario posible),
// así que se repasa: cada uno vuelve a elegir viendo a todos y cambia solo si mejora estrictamente (keep).
// Se repite hasta que nadie cambia o hasta maxPasses. reqOf(item) → [reqMap, reqMapNext]. Muta breakStart.
const MAX_PLAN_PASSES = 10;
const planBreaks = (items, others, reqOf, maxPasses = MAX_PLAN_PASSES) => {
  for (const it of items) {
    if (!it.lunchMins) continue;
    it.breakStart = pickBreak(it.userId, it.start, it.end, it.lunchMins, others, ...reqOf(it));
  }
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = 0;
    for (const it of items) {
      if (!it.breakStart) continue;
      const [req, reqNext] = reqOf(it);
      const nb = pickBreak(it.userId, it.start, it.end, it.lunchMins, others, req, reqNext, null, it.breakStart);
      if (nb !== it.breakStart) { it.breakStart = nb; changed++; }
    }
    if (!changed) break;
  }
  return items;
};

// Estima el break de los que todavía no entraron, en orden de entrada y en una sola pasada: sin esto,
// los intervalos siguientes se ven con todos trabajando el turno completo y los breaks de los que ya
// están se amontonan ahí. Un break ya planificado se conserva salvo que haya uno estrictamente mejor
// (keep). reqOf(item) → [reqMap, reqMapNext]. Muta breakStart.
const estimateBreaks = (items, others, reqOf) => {
  for (const it of items) {
    if (!it.lunchMins) continue;
    it.breakStart = pickBreak(it.userId, it.start, it.end, it.lunchMins, others, ...reqOf(it), null, it.breakStart);
  }
  return items;
};

module.exports = { INTERVALS, pickBreak, planBreaks, estimateBreaks, activeAt, onBreakAt, coveredIdxs };
