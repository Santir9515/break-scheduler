// Alertas de reasignación de breaks, guardadas en el navegador del supervisor
const KEY = "bsched_pending_alerts";
const MAX = 100; // se guardan las últimas

export const loadPendingAlerts = () => {
  try { return JSON.parse(localStorage.getItem(KEY))||[]; } catch { return []; }
};

// Agrega una alerta; si ya estaba (mismo id, por ejemplo llegó por el socket y por la respuesta) no la repite
export const addPendingAlert = alert => {
  const prev=loadPendingAlerts();
  if (alert.id&&prev.some(a=>a.id===alert.id)) return prev;
  const all=[...prev,alert].slice(-MAX);
  localStorage.setItem(KEY,JSON.stringify(all));
  return all;
};

export const hasPendingAlert = id => loadPendingAlerts().some(a=>a.id===id);
