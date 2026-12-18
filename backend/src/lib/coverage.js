// Cobertura proyectada de las próximas horas y cupos para el supervisor.
// El cliente paga sin penalidad entre el 90% y el 110% del requerido de cada intervalo de 30 minutos;
// el objetivo es el 100%. Debajo del 100% se avisa cuántos asesores faltan; encima del 110%, cuántos se
// pueden pasar a auxiliar.
const crypto = require('crypto');
const { activeAt } = require('./breakAlgo');
const { m2t, todayISO, nowMins, dayNameOf, addDays } = require('./time');
const { activeSessionsOf, expectedOf, withEstimates, relativeTo, requiredMap, saveAlert } = require('./breakService');

const HORIZON_MINS = 120; // el intervalo actual y los que empiezan en las 2 horas siguientes

// Cupos enteros de un intervalo según la banda del cliente. null si está entre el 100% y el 110% (o sin requerido).
// deficit: add = asesores para llegar al 100%; addToBand = para salir de la penalidad (90%), 0 si no penaliza.
// exceso: removeToBand = mínimo a pasar a auxiliar para no penalizar (110%); removeMax = máximo sin bajar del 100%.
// Se compara en enteros (×10) para no depender de decimales: 110% de 55 es 60,5 → se permiten 60.
const cuposFor = (required, projected) => {
  if (!required || required <= 0) return null;
  if (projected < required) {
    const minOk = Math.ceil(required * 9 / 10); // 90%
    return { kind: 'deficit', add: required - projected, addToBand: Math.max(0, minOk - projected) };
  }
  if (projected * 10 > required * 11) {
    const maxOk = Math.floor(required * 11 / 10); // 110%
    return { kind: 'exceso', removeToBand: projected - maxOk, removeMax: projected - required };
  }
  return null;
};

// Proyección de los intervalos de las próximas HORIZON_MINS, por campaña: cuenta a los logueados (con su
// break) y a los que todavía no entraron (con su break planificado o estimado). El que pasó su hora de
// entrada sin loguearse ya no cuenta (expectedOf), así que en horario de ingresos se va actualizando.
// El intervalo en curso se mide en este minuto; los siguientes, al empezar.
const upcomingCoverage = async (client, tenantId, today = todayISO(), nm = nowMins()) => {
  const active = await activeSessionsOf(client, tenantId, today);
  const expected = await withEstimates(client, tenantId, active, await expectedOf(client, tenantId, today, today, nm));
  const all = relativeTo([...active, ...expected], { dayDate: today });
  const campaigns = [...new Set(all.map(s => s.campaignId || null))];
  if (!campaigns.length) return [];

  const first = Math.floor(nm / 30) * 30;
  const slots = [];
  for (let t = first; t <= nm + HORIZON_MINS; t += 30) slots.push(t);

  const out = [];
  for (const campaignId of campaigns) {
    const people = all.filter(s => (s.campaignId || null) === campaignId);
    const req = await requiredMap(client, tenantId, campaignId, dayNameOf(today));
    const reqNext = await requiredMap(client, tenantId, campaignId, dayNameOf(addDays(today, 1)));
    const intervals = slots.map(t => {
      const interval = m2t(t);
      const required = Number((t >= 1440 ? reqNext : req)[interval] || 0);
      const projected = activeAt(people, null, Math.max(t, nm));
      return {
        date: t >= 1440 ? addDays(today, 1) : today, interval, required, projected,
        pct: required ? Math.round(projected / required * 1000) / 10 : null,
        current: t === first, cupos: cuposFor(required, projected),
      };
    });
    out.push({ campaignId, intervals });
  }
  return out;
};

// ¿Hay que avisar? La primera vez que el intervalo queda fuera de rango, si pasa de déficit a exceso (o al
// revés) o si empeora (faltan más o sobran más). Si mejora no se avisa de nuevo: el panel lo muestra en vivo.
const worth = (prev, cupos) => {
  if (!prev) return true;
  if (prev.kind !== cupos.kind) return true;
  return cupos.kind === 'deficit' ? cupos.add > prev.add : cupos.removeMax > prev.removeMax;
};

const keyOf = (campaignId, iv) => `${campaignId || '-'}|${iv.date}|${iv.interval}`;

// Avisos de cobertura para los supervisores (quedan guardados). Devuelve los nuevos.
const coverageAlerts = async (client, tenantId, upcoming) => {
  const created = [];
  for (const { campaignId, intervals } of upcoming) {
    for (const iv of intervals) {
      if (!iv.cupos) continue;
      const key = keyOf(campaignId, iv);
      const { rows: [last] } = await client.query(
        `SELECT data FROM alerts WHERE tenant_id=$1 AND data->>'type'='coverage' AND data->>'key'=$2
         ORDER BY created_at DESC LIMIT 1`, [tenantId, key]);
      if (!worth(last?.data?.cupos, iv.cupos)) continue;
      created.push(await saveAlert(client, tenantId, {
        id: crypto.randomUUID(), type: 'coverage', key, timestamp: new Date().toISOString(), campaignId,
        date: iv.date, interval: iv.interval, required: iv.required, projected: iv.projected, pct: iv.pct, cupos: iv.cupos,
      }));
    }
  }
  return created;
};

module.exports = { HORIZON_MINS, cuposFor, upcomingCoverage, coverageAlerts, worth };
