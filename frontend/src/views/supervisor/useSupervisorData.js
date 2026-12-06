import { useState, useEffect, useCallback, useRef } from "react";
import { sessionsAPI, usersAPI, schedulesAPI, getSocket } from "../../api";
import { mapSession } from "../../lib/sessions";
import { loadPendingAlerts, addPendingAlert, hasPendingAlert } from "../../lib/pendingAlerts";

// Datos del supervisor. Cada 10 s (y con cada evento del socket) se refrescan las sesiones;
// usuarios, requerido y jornadas, una vez por minuto o con syncData(true).
// onReassigned(alerta): el servidor movió breaks al cerrarse sesiones (también las vencidas, que cierra solo).
export function useSupervisorData(onReassigned) {
  const onReassignedRef=useRef(onReassigned);
  onReassignedRef.current=onReassigned;
  const [sessions,setSessions]=useState([]);
  const [users,setUsers]=useState([]);
  const [required,setRequired]=useState(null);
  const [weekly,setWeekly]=useState({});
  const [pendingAlerts,setPendingAlerts]=useState(loadPendingAlerts);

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
    if (full) setPendingAlerts(loadPendingAlerts());
  },[]);

  useEffect(()=>{
    syncData(true);
    const t=setInterval(()=>syncData(false),10000);
    const tFull=setInterval(()=>syncData(true),60000);
    const socket=getSocket();
    const onEvent=()=>syncData(false);
    const onReassignedEvent=alert=>{
      const isNew=!hasPendingAlert(alert.id);
      setPendingAlerts(addPendingAlert(alert));
      if (isNew) onReassignedRef.current?.(alert);
      syncData(false);
    };
    if (socket) {
      socket.on("session:ended",onEvent);
      socket.on("break:assigned",onEvent);
      socket.on("breaks:reassigned",onReassignedEvent);
    }
    return ()=>{
      clearInterval(t);
      clearInterval(tFull);
      if (socket) {
        socket.off("session:ended",onEvent);
        socket.off("break:assigned",onEvent);
        socket.off("breaks:reassigned",onReassignedEvent);
      }
    };
  },[syncData]);

  return {sessions,users,required,weekly,pendingAlerts,setPendingAlerts,syncData};
}
