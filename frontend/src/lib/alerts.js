// Avisos al supervisor: los guarda el servidor; acá solo se juntan los que llegan por distintas vías
export const MAX_ALERTS = 100; // se muestran los últimos

// Une listas de avisos sin repetir (mismo id: llegó por el socket, por la respuesta y al cargar),
// del más viejo al más nuevo
export const mergeAlerts = (...lists) => {
  const byId = new Map();
  for (const a of lists.flat()) if (a?.id && !byId.has(a.id)) byId.set(a.id, a);
  return [...byId.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-MAX_ALERTS);
};

// Cuántos llegaron después de la última vez que el supervisor abrió Alertas (seenAt null = nunca)
export const unseenCount = (alerts, seenAt) => {
  const since = seenAt ? Date.parse(seenAt) : -Infinity;
  return alerts.filter(a => Date.parse(a.timestamp) > since).length;
};

// Antes se guardaban en el navegador: se borra lo que haya quedado
export const clearLegacyAlerts = () => { try { localStorage.removeItem("bsched_pending_alerts"); } catch { /* sin localStorage */ } };
