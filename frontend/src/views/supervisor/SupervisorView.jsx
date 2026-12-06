import { useState, useMemo, useCallback } from "react";
import { sessionsAPI, breaksAPI } from "../../api";
import { C, badgeStyle, headerBtn } from "../../theme";
import { todayES, fmtClock } from "../../lib/time";
import { addPendingAlert } from "../../lib/pendingAlerts";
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

const tabStyle = active => ({
  padding:"10px 16px",border:"none",borderBottom:active?`2px solid ${C.yellow}`:"2px solid transparent",
  background:"transparent",color:active?C.gray900:C.textSec,cursor:"pointer",fontSize:13,
  fontWeight:active?600:400,whiteSpace:"nowrap",transition:"all .15s"
});

export default function SupervisorView({auth,onLogout}) {
  const [tab,setTab]=useState("dashboard");
  const [selectedDay,setSelectedDay]=useState(todayES());
  const [cmsData,setCmsData]=useState(null); // se guarda acá para no perderlo al cambiar de pestaña
  const [toast,showToast]=useToast();
  const {sessions,users,required,weekly,pendingAlerts,setPendingAlerts,syncData}=useSupervisorData();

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

  // Finaliza la sesión; si el servidor reasignó breaks de otros, queda una alerta
  const endSession=useCallback(async sessionId=>{
    try {
      const leaving=sessions.find(s=>s.id===sessionId);
      const res=await sessionsAPI.end(sessionId);
      const changed=res?.changed||[];
      if (changed.length>0&&leaving) {
        setPendingAlerts(addPendingAlert({
          id:`ral_${Date.now()}`,type:"reassignment",timestamp:new Date().toISOString(),
          leaving:leaving.name,
          changed:changed.map(c=>({name:sessions.find(s=>s.userId===c.userId)?.name||"Asesor",breakStart:c.breakStart,breakEnd:c.breakEnd})),
        }));
      }
      await syncData(false);
      showToast(changed.length>0?`Sesión finalizada. ${changed.length} break(s) reasignados.`:"Sesión finalizada.",changed.length>0?"warning":"success");
    } catch(err) {
      showToast(err?.error||"No se pudo finalizar la sesión","error");
    }
  },[sessions,syncData,showToast,setPendingAlerts]);

  const tabs=[
    ["dashboard","Dashboard"],["sesiones",`Sesiones (${activeSessions.length})`],["asesores",`Asesores (${advisors.length})`],
    ["breaks","Breaks"],["alertas","Alertas"],["cms","Análisis CMS"],["config","Configuración"],
  ];

  return (
    <div style={{fontFamily:"system-ui,sans-serif",color:C.text,minHeight:"100vh",background:C.bgSecondary}}>
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}

      <div style={{background:C.gray900,color:C.white,display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",padding:"0.75rem 1.25rem"}}>
        <Brand titleWeight={600}/>
        <span style={{...badgeStyle("yellow"),marginLeft:4}}>Supervisor</span>
        {activeSessions.length>0&&<span style={badgeStyle("success")}>{activeSessions.length} activos</span>}
        {coverage.below100.length>0&&<span style={badgeStyle("danger")}>{coverage.below100.length} en riesgo</span>}
        <div style={{flex:1}}/>
        <span style={{fontSize:12,color:"rgba(255,255,255,0.6)"}}>{fmtClock(new Date())} · {auth.user.name}</span>
        <button onClick={()=>syncData(true)} style={headerBtn}>↻</button>
        <button onClick={onLogout} style={headerBtn}>Cerrar sesión</button>
      </div>

      <div style={{background:C.white,borderBottom:`1px solid ${C.border}`,display:"flex",padding:"0 1rem",overflowX:"auto"}}>
        {tabs.map(([t,l])=><button key={t} onClick={()=>setTab(t)} style={tabStyle(tab===t)}>{l}</button>)}
      </div>

      <div style={{padding:"1.25rem"}}>
        {tab==="dashboard"&&<DashboardTab weekly={weekly} selectedDay={selectedDay} onSelectDay={setSelectedDay}
          coverage={coverage} activeCount={activeSessions.length}/>}
        {tab==="sesiones"&&<SessionsTab activeSessions={activeSessions} onReassign={reassignBreak} onEnd={endSession}/>}
        {tab==="asesores"&&<AdvisorsTab advisors={advisors} weekly={weekly} activeSessions={activeSessions}
          syncData={syncData} showToast={showToast}/>}
        {tab==="breaks"&&<BreaksTab activeSessions={activeSessions} required={required} onReassign={reassignBreak} showToast={showToast}/>}
        {tab==="alertas"&&<AlertsTab alerts={pendingAlerts}/>}
        {tab==="cms"&&<CmsTab cmsData={cmsData} setCmsData={setCmsData} advisors={advisors} weekly={weekly} showToast={showToast}/>}
        {tab==="config"&&<ConfigTab required={required} syncData={syncData} showToast={showToast}/>}
      </div>
    </div>
  );
}
