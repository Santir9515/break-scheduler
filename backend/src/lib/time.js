// Todo el "hoy" del sistema se calcula en la zona horaria de la operación (config.tz),
// no en la del servidor (UTC en la mayoría de los VPS).
const config = require('../config');

const DAYS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const parts = (d = new Date()) => {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const o = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour, mi: +o.minute };
};

const todayISO = (d = new Date()) => {
  const p = parts(d);
  return `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
};
const nowMins = (d = new Date()) => { const p = parts(d); return p.h * 60 + p.mi; };

// Día de la semana de una fecha ISO 'YYYY-MM-DD' (sin depender de TZ)
const dayNameOf = iso => {
  const [y, m, d] = iso.split('-').map(Number);
  return DAYS_ES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
const dayNameToday = () => dayNameOf(todayISO());

const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const t2m = t => { if (!t) return 0; const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const m2t = m => {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};
const isValidTime = t => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(t || ''));
const lunchFor = (s, e) => {
  let sm = t2m(s), em = t2m(e);
  if (em <= sm) em += 1440;
  return Math.floor((em - sm) / 60) * 5;
};

module.exports = { DAYS_ES, todayISO, nowMins, dayNameOf, dayNameToday, addDays, t2m, m2t, isValidTime, lunchFor };
