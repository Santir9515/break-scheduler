// Alertas de reasignación de breaks, guardadas en el navegador del supervisor
const KEY = "bsched_pending_alerts";

export const loadPendingAlerts = () => {
  try { return JSON.parse(localStorage.getItem(KEY))||[]; } catch { return []; }
};

export const addPendingAlert = alert => {
  const all=[...loadPendingAlerts(),alert];
  localStorage.setItem(KEY,JSON.stringify(all));
  return all;
};
