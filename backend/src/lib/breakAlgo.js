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

// others: [{ userId, start, end, lunchMins, breakStart|null, offset? }]
// reqMap: { "00:00": 4, ... } del día del turno; reqMapNext: el del día siguiente (para lo posterior a
// medianoche; si no se pasa, se usa el mismo). notBefore: minuto absoluto desde el que se puede
// empezar (el "ahora" del asesor; null = sin límite, como al planificar otro día).
// Devuelve 'HH:MM' o null (sin almuerzo, o ya pasó todo horario posible).
const pickBreak = (userId, start, end, lunchMins, others, reqMap, reqMapNext = reqMap, notBefore = null) => {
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

  const cache = new Map(); // presentes por intervalo absoluto
  const presentAt = t => {
    if (!cache.has(t)) cache.set(t, activeAt(others, userId, t));
    return cache.get(t);
  };
  let best = null, bestScore = Infinity;
  for (let slot = Math.ceil(earliest / 30) * 30; slot <= Math.floor(latest / 30) * 30; slot += 30) {
    let score = 0;
    for (let i = Math.floor(slot / 30); i < Math.ceil((slot + lunchMins) / 30); i++) {
      const t = i * 30;
      const req = (t >= 1440 ? reqMapNext : reqMap)[INTERVALS[((i % 48) + 48) % 48]] || 0;
      if (!req) continue;
      const after = presentAt(t);
      if (after < req) score += (req - after) * 1000;
      else if (after === req) score += 1;
    }
    if (score < bestScore) { bestScore = score; best = slot; }
  }
  return m2t(best != null ? best : Math.ceil(earliest / 30) * 30);
};

module.exports = { INTERVALS, pickBreak, activeAt, coveredIdxs };
