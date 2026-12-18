import { useState, useMemo, useCallback, useEffect } from "react";
import { sessionsAPI, breaksAPI } from "../../api";
import { badge, headerBtn } from "../../theme";
import { todayES, fmtClock } from "../../lib/time";
import { unseenCount } from "../../lib/alerts";
import { cuposText } from "../../lib/cupos";
import { useToast } from "../../hooks/useToast";
import Toast from "../../components/Toast";
import Brand from "../../components/Brand";
import { useSupervisorData } from "./useSupervisorData";
import { useCoverage } from "./useCoverage";
import DashboardTab from "./DashboardTab";
import SessionsTab from "./SessionsTab";
import AdvisorsTab from "./AdvisorsTab";
import BreaksTab from "./BreaksTab";
import AlertsTab from "./AlertsTab";
import CmsTab from "./CmsTab";
import ConfigTab from "./ConfigTab";

const tabClass = active =>
  `py-2.5 px-4 border-b-2 bg-transparent cursor-pointer text-[13px] whitespace-nowrap transition-all duration-150 ${
    active?"border-yellow text-ink font-semibold":"border-transparent text-muted font-normal"}`;

export default function SupervisorView({auth,onLogout,onChangePassword}) {
  const [tab,setTab]=useState("dashboard");
  const [selectedDay,setSelectedDay]=useState(todayES());
  const [cmsData,setCmsData]=useState(null); // se guarda acá para no perderlo al cambiar de pestaña
  const [toast,showToast]=useToast();
  // Reasignaciones que no hizo este supervisor (cierre del asesor, de otro supervisor o automático por vencimiento)
  const onReassigned=useCallback(a=>{
    if (a.type==="missed") return showToast(`${a.name}: ya pasó su horario de almuerzo, no se asignó break. Mirá Alertas.`,"warning");
    if (a.type==="coverage") return showToast(`${a.interval} (${a.pct}%): ${cuposText(a.cupos)}.`,a.cupos.kind==="deficit"?"error":"warning");
    const quien=a.reason==="auto"?`Sesión vencida de ${a.leaving}`:a.leaving;
    showToast(`${quien}: ${a.changed.length} break(s) reasignados. Mirá Alertas.`,"warning");
  },[showToast]);
  const {sessions,users,required,weekly,alerts,alertsSeenAt,upcoming,addAlerts,markAlertsSeen,syncData}=useSupervisorData(onReassigned);
  // Avisos que este supervisor todavía no vio (incluidos los de cuando no tenía la pantalla abierta)
  const unseen=alertsSeenAt===undefined?0:unseenCount(alerts,alertsSeenAt);
  // Con Alertas abierta, lo que hay (y lo que llega) queda visto
  useEffect(()=>{ if (tab==="alertas"&&unseen>0) markAlertsSeen(); },[tab,unseen,markAlertsSeen]);

  const activeSessions=useMemo(()=>sessions.filter(s=>s.active),[sessions]);
  const advisors=useMemo(()=>users.filter(u=>u.role==="advisor"),[users]);
  const coverage=useCoverage({activeSessions,advisors,weekly,required,selectedDay});

  const reassignBreak=useCallback(async sessionId=>{
    try {
      const brk=await breaksAPI.assign(sessionId);
      await syncData(false);
      showToast(`Break reasignado: ${brk.break_start?.slice(0,5)} — ${brk.break_end?.slice(0,5)}`);
    } catch(err) {
      showToast(err?.error||"No se pudo reasignar el break","error");
    }
  },[syncData,showToast]);

  // Finaliza la sesión; si el servidor reasignó breaks de otros, queda la alerta que arma el servidor
  // (la misma que llega por el socket: no se duplica)
  const endSession=useCallback(async sessionId=>{
    const s=activeSessions.find(x=>x.id===sessionId);
    if (!window.confirm(`¿Finalizar la sesión de ${s?.name||"este asesor"}? Los breaks pendientes del resto se van a recalcular.`)) return;
    try {
      const res=await sessionsAPI.end(sessionId);
      const changed=res?.changed||[];
      if (res?.reassignment) addAlerts([res.reassignment]);
      await syncData(false);
      showToast(changed.length>0?`Sesión finalizada. ${changed.length} break(s) reasignados.`:"Sesión finalizada.",changed.length>0?"warning":"success");
    } catch(err) {
      showToast(err?.error||"No se pudo finalizar la sesión","error");
    }
  },[syncData,showToast,addAlerts,activeSessions]);

  const tabs=[
    ["dashboard","Dashboard"],["sesiones",`Sesiones (${activeSessions.length})`],["asesores",`Asesores (${advisors.length})`],
    ["breaks","Breaks"],["alertas",unseen>0?`Alertas (${unseen})`:"Alertas"],["cms","Análisis CMS"],["config","Configuración"],
  ];

  return (
    <div className="text-ink min-h-screen bg-page">
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}

      <div className="bg-ink text-white flex items-center gap-3 flex-wrap py-3 px-5">
        <Brand titleWeight={600}/>
        <span className={`${badge("yellow")} ml-1`}>Supervisor</span>
        {activeSessions.length>0&&<span className={badge("success")}>{activeSessions.length} activos</span>}
        {coverage.below100.length>0&&<span className={badge("danger")}>{coverage.below100.length} en riesgo</span>}
        <div className="flex-1"/>
        <span className="text-[12px] text-white/60">{fmtClock(new Date())} · {auth.user.name}</span>
        <button onClick={()=>syncData(true)} className={headerBtn}>↻</button>
        {onChangePassword&&<button onClick={onChangePassword} className={headerBtn}>Mi contraseña</button>}
        <button onClick={onLogout} className={headerBtn}>Cerrar sesión</button>
      </div>

      <div className="bg-white border-b border-line flex px-4 overflow-x-auto">
        {tabs.map(([t,l])=><button key={t} onClick={()=>setTab(t)} className={tabClass(tab===t)}>{l}</button>)}
      </div>

      <div className="p-5">
        {tab==="dashboard"&&<DashboardTab weekly={weekly} selectedDay={selectedDay} onSelectDay={setSelectedDay}
          coverage={coverage} activeCount={activeSessions.length} upcoming={upcoming}/>}
        {tab==="sesiones"&&<SessionsTab activeSessions={activeSessions} onReassign={reassignBreak} onEnd={endSession}/>}
        {tab==="asesores"&&<AdvisorsTab advisors={advisors} weekly={weekly} activeSessions={activeSessions}
          syncData={syncData} showToast={showToast}/>}
        {tab==="breaks"&&<BreaksTab activeSessions={activeSessions} required={required} onReassign={reassignBreak} showToast={showToast}/>}
        {tab==="alertas"&&<AlertsTab alerts={alerts}/>}
        {tab==="cms"&&<CmsTab cmsData={cmsData} setCmsData={setCmsData} advisors={advisors} weekly={weekly} showToast={showToast}/>}
        {tab==="config"&&<ConfigTab required={required} syncData={syncData} showToast={showToast}/>}
      </div>
    </div>
  );
}
