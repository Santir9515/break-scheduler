import { useState, useEffect, useCallback, useRef } from "react";
import { sessionsAPI, breaksAPI, getSocket } from "../../api";
import { mapSession } from "../../lib/sessions";
import { todayES, breakEndOf } from "../../lib/time";
import { useTenant } from "../../tenant";

const ASSIGN_AFTER_MINS = 30;

// Abre el cliente de correo del asesor con el aviso del break (firma: la app y su organización)
const mailBreak = (s,subject,text,orgName) => {
  if (!s.email) return;
  const body=`Hola ${s.name},\n\n${text}\n\nBreak Scheduler${orgName?` · ${orgName}`:""}`;
  window.open(`mailto:${s.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,"_blank");
};

// Sesión del asesor: se sincroniza cada 30 s y por socket. A los 30 min del login,
// si todavía no tiene break, se lo pide al servidor. Detecta reasignaciones para avisar.
export function useAdvisorSession(user,showToast) {
  const orgRef=useRef(); // nombre de la organización para firmar los correos (sin re-suscribir efectos)
  orgRef.current=useTenant()?.name;
  const [session,setSession]=useState(null);
  const [tick,setTick]=useState(0);
  const [reassigned,setReassigned]=useState(false);
  const assigned=useRef(false);
  const prevBreak=useRef(undefined);

  const syncSession=useCallback(async ()=>{
    try {
      const apiSess=await sessionsAPI.me();
      if (!apiSess) return null;
      const s={...mapSession(apiSess),name:user.name,dni:user.dni,email:user.email||"",day:todayES()};
      // Cambió el break respecto al último visto: fue reasignado
      if (prevBreak.current!==undefined && s.breakStart!==prevBreak.current && s.breakStart!==null) {
        setReassigned(true);
        mailBreak(s,"Tu almuerzo fue reasignado — Break Scheduler",
          `Tu almuerzo fue reasignado.\n\nNuevo horario: ${s.breakStart} — ${s.breakEnd||breakEndOf(s.breakStart,s.lunchMins)}`,orgRef.current);
      }
      prevBreak.current=s.breakStart;
      setSession(s);
      return s;
    } catch {
      return null; // sin conexión: se mantiene lo último mostrado y se reintenta en el próximo ciclo
    }
  },[user]);

  useEffect(()=>{
    syncSession();

    const socket=getSocket();
    if (socket) {
      socket.on("break:assigned", async (data)=>{
        if (data.userId===user.id) {
          await syncSession();
          showToast(`Tu almuerzo fue asignado: ${data.breakStart} — ${data.breakEnd}`);
        }
      });
    }

    const interval=setInterval(async ()=>{
      setTick(t=>t+1);
      const s=await syncSession();
      if (!s||!s.active||s.breakAssigned||s.breakMissed||assigned.current) return;
      if ((Date.now()-new Date(s.loginTime))/60000<ASSIGN_AFTER_MINS) return;
      assigned.current=true;
      try {
        const brk=await breaksAPI.assign(s.id);
        const nb=brk.break_start?.slice(0,5);
        const end=brk.break_end?.slice(0,5)||breakEndOf(nb,s.lunchMins);
        prevBreak.current=nb;
        setSession(prev=>({...prev,breakStart:nb,breakEnd:end,breakAssigned:true}));
        showToast(`Tu almuerzo fue asignado: ${nb} — ${end}`);
        mailBreak(s,"Tu almuerzo fue asignado — Break Scheduler",
          `Tu almuerzo fue asignado.\n\nHorario: ${nb} — ${end} (${s.lunchMins} min)`,orgRef.current);
      } catch(err) {
        // Ya pasó su ventana de almuerzo: el servidor marcó la sesión, no tiene sentido reintentar
        if (err?.code==="BREAK_WINDOW_PASSED") { await syncSession(); return; }
        assigned.current=false; // reintenta en el próximo ciclo
      }
    },30000);

    return ()=>{
      clearInterval(interval);
      if (socket) socket.off("break:assigned");
    };
  },[syncSession,showToast,user.id]);

  return {session,tick,reassigned,closeReassigned:()=>setReassigned(false)};
}
