// Algoritmo de asignación de break (única fuente de verdad; el frontend ya no lo duplica)
const { t2m, m2t } = require('./time');

const INTERVALS = Array.from({ length: 48 }, (_, i) =>
  `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}`);

const coveredIdxs = (startM, durM) => {
  const r = [];
  for (let i = Math.floor(startM / 30); i < Math.ceil((startM + durM) / 30); i++) r.push(((i % 48) + 48) % 48);
  return r;
};

// others: [{ userId, start, end, lunchMins, breakStart|null }]
const buildActiveMap = (others, excludeUserId) => {
  const a = new Array(48).fill(0);
  for (const s of others) {
    if (s.userId === excludeUserId) continue;
    const sm = t2m(s.start);
    let em = t2m(s.end);
    if (em <= sm) em += 1440;
    const bsm = s.breakStart ? t2m(s.breakStart) : null;
    const bem = bsm != null ? bsm + s.lunchMins : null;
    for (let i = 0; i < 48; i++) {
      const is = i * 30;
      // el turno puede cruzar medianoche: probamos el intervalo y su equivalente +24h
      for (const t of [is, is + 1440]) {
        if (sm <= t && t < em) {
          if (bsm != null && ((bsm <= t && t < bem) || (bsm <= t - 1440 && t - 1440 < bem))) continue;
          a[i]++;
          break;
        }
      }
    }
  }
  return a;
};

// reqMap: { "00:00": 4, ... }. Devuelve 'HH:MM' o null.
const pickBreak = (userId, start, end, lunchMins, others, reqMap) => {
  if (!lunchMins) return null;
  const sm = t2m(start);
  let em = t2m(end);
  if (em <= sm) em += 1440;
  const earliest = sm + 90;
  const latest = em - lunchMins - 90;

  if (earliest > latest) {
    const c = Math.round((sm + em - lunchMins) / 2 / 30) * 30;
    return m2t(Math.max(sm + 90, Math.min(c, em - lunchMins - 90)));
  }

  const oa = buildActiveMap(others, userId);
  let best = null, bestScore = Infinity;
  for (let slot = Math.ceil(earliest / 30) * 30; slot <= Math.floor(latest / 30) * 30; slot += 30) {
    let score = 0;
    for (const idx of coveredIdxs(slot, lunchMins)) {
      const req = reqMap[INTERVALS[idx]] || 0;
      if (!req) continue;
      const after = oa[idx];
      if (after < req) score += (req - after) * 1000;
      else if (after === req) score += 1;
    }
    if (score < bestScore) { bestScore = score; best = slot; }
  }
  return m2t(best != null ? best : Math.ceil(earliest / 30) * 30);
};

module.exports = { INTERVALS, pickBreak, buildActiveMap, coveredIdxs };
