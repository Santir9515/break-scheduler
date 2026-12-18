import { useState, useEffect, useCallback, useRef } from "react";
import { sessionsAPI, usersAPI, schedulesAPI, alertsAPI, coverageAPI, getSocket } from "../../api";
import { mapSession } from "../../lib/sessions";
import { mergeAlerts, clearLegacyAlerts } from "../../lib/alerts";

// Datos del supervisor. Cada 10 s (y con cada evento del socket) se refrescan las sesiones;
// usuarios, requerido y jornadas, una vez por minuto o con syncData(true).
// onReassigned(alerta): el servidor movió breaks al cerrarse sesiones (también las vencidas, que cierra solo).
// Los avisos los guarda el servidor: se cargan al entrar (y una vez por minuto) y se suman los que llegan en vivo.
// alertsSeenAt: hasta cuándo los vio este supervisor.
// upcoming: cobertura proyectada de las próximas 2 horas con los cupos (el servidor la recalcula cada minuto).
export function useSupervisorData(onReassigned) {
  const onReassignedRef=useRef(onReassigned);
  onReassignedRef.current=onReassigned;
  const [sessions,setSessions]=useState([]);
  const [users,setUsers]=useState([]);
  const [required,setRequired]=useState(null);
  const [weekly,setWeekly]=useState({});
  const [alerts,setAlertsState]=useState([]);
  const [alertsSeenAt,setAlertsSeenAt]=useState(undefined); // undefined = todavía no se cargó
  const [upcoming,setUpcoming]=useState([]);
  const alertIds=useRef(new Set()); // para saber si un aviso del socket es nuevo
  // Suma avisos a los que ya hay (sin repetir)
  const addAlerts=useCallback(list=>{
    list.forEach(a=>a?.id&&alertIds.current.add(a.id));
    setAlertsState(prev=>mergeAlerts(prev,list));
  },[]);

  const syncData=useCallback(async (full=true)=>{
    try {
      const [apiSessions,apiUsers,apiRequired,apiWeekly]=await Promise.all([
        sessionsAPI.list(),
        full?usersAPI.list():null,
        full?schedulesAPI.required():null,
        full?schedulesAPI.weeklyAll():null,
      ]);
      setSessions(apiSessions.map(mapSession));
      if (apiUsers) setUsers(apiUsers);
      if (apiRequired) setRequired(apiRequired);
      if (apiWeekly) setWeekly(apiWeekly);
    } catch {
      // sin conexión: se mantiene lo último y se reintenta en el próximo ciclo
    }
    if (full) {
      try {
        const res=await alertsAPI.list();
        addAlerts(res.alerts||[]);
        setAlertsSeenAt(res.seenAt||null);
      } catch {
        // se reintenta en el próximo ciclo completo
      }
      try { setUpcoming((await coverageAPI.upcoming()).campaigns||[]); } catch { /* llega por el socket */ }
    }
  },[addAlerts]);

  useEffect(()=>{
    clearLegacyAlerts();
    syncData(true);
    const t=setInterval(()=>syncData(false),10000);
    const tFull=setInterval(()=>syncData(true),60000);
    const socket=getSocket();
    const onEvent=()=>syncData(false);
    const onReassignedEvent=alert=>{
      const isNew=!alertIds.current.has(alert.id);
      addAlerts([alert]);
      if (isNew) onReassignedRef.current?.(alert);
      syncData(false);
    };
    if (socket) {
      socket.on("session:ended",onEvent);
      socket.on("break:assigned",onEvent);
      socket.on("breaks:reassigned",onReassignedEvent);
      socket.on("coverage:upcoming",setUpcoming);
    }
    return ()=>{
      clearInterval(t);
      clearInterval(tFull);
      if (socket) {
        socket.off("session:ended",onEvent);
        socket.off("break:assigned",onEvent);
        socket.off("breaks:reassigned",onReassignedEvent);
        socket.off("coverage:upcoming",setUpcoming);
      }
    };
  },[syncData,addAlerts]);

  // Abrir Alertas: los marca como vistos (ya, en pantalla; y en el servidor para la próxima vez)
  const markAlertsSeen=useCallback(async ()=>{
    setAlertsSeenAt(new Date().toISOString());
    try { const r=await alertsAPI.markSeen(); if (r?.seenAt) setAlertsSeenAt(r.seenAt); } catch { /* se marca la próxima vez */ }
  },[]);

  return {sessions,users,required,weekly,alerts,alertsSeenAt,upcoming,addAlerts,markAlertsSeen,syncData};
}
