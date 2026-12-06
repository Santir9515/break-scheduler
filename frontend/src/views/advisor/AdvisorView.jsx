import { useMemo } from "react";
import { C, card, metric, headerBtn } from "../../theme";
import { t2m, workedMins, nowMins, todayES, breakEndOf, fmtClock } from "../../lib/time";
import { useToast } from "../../hooks/useToast";
import { useAdvisorSession } from "./useAdvisorSession";
import Toast from "../../components/Toast";
import Brand from "../../components/Brand";
import BreakReassignedModal from "../../components/BreakReassignedModal";
import BreakCountdown from "./BreakCountdown";

const sectionTitle = {fontSize:12,color:C.textSec,marginBottom:"1rem",fontWeight:600,textTransform:"uppercase",letterSpacing:.5};
const banner = (bg,border) => ({background:bg,border:`2px solid ${border}`,borderRadius:10,padding:"1rem 1.25rem",marginBottom:"1rem"});

export default function AdvisorView({auth,onLogout}) {
  const [toast,showToast]=useToast(6000);
  const {session,tick,reassigned,closeReassigned}=useAdvisorSession(auth.user,showToast);

  // Minutos que faltan para la asignación automática (se recalcula en cada ciclo de 30 s)
  const minsUntil=useMemo(()=>{
    if (!session||session.breakAssigned) return null;
    return Math.max(0,Math.ceil(30-(Date.now()-new Date(session.loginTime))/60000));
  },[session,tick]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!session) return <div style={{padding:"2rem",textAlign:"center",color:C.textSec,fontFamily:"system-ui,sans-serif"}}>Cargando sesión...</div>;

  const nm=nowMins();
  const breakEnd=session.breakStart?breakEndOf(session.breakStart,session.lunchMins):null;
  const bsm=session.breakStart?t2m(session.breakStart):null;
  const isOnBreak=bsm!=null&&nm>=bsm&&nm<bsm+session.lunchMins;
  const isBreakSoon=!isOnBreak&&bsm!=null&&bsm>nm&&bsm-nm<=15;
  const wH=(workedMins(session.startTime,session.endTime)/60).toFixed(1);
  const progress=session.breakAssigned?100:Math.min(100,Math.round(((30-(minsUntil||30))/30)*100));

  return (
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column",fontFamily:"system-ui,sans-serif",color:C.text,background:C.bgSecondary}}>
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}
      {reassigned&&<BreakReassignedModal session={session} onClose={closeReassigned}/>}

      <div style={{background:C.gray900,color:C.white,display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0.875rem 1.25rem"}}>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
          <Brand/>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:16}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div style={{width:34,height:34,borderRadius:"50%",background:C.yellow,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:600,color:C.gray900}}>
              {session.name.split(" ").map(n=>n[0]).slice(0,2).join("")}
            </div>
            <div>
              <div style={{fontWeight:500,fontSize:13}}>{session.name}</div>
              <div style={{fontSize:11,color:"rgba(255,255,255,0.6)"}}>Legajo {session.dni}</div>
            </div>
          </div>
          <div style={{textAlign:"right"}}>
            <div style={{fontSize:18,fontWeight:600,color:C.yellow}}>{fmtClock(new Date())}</div>
            <div style={{fontSize:11,color:"rgba(255,255,255,0.6)"}}>Login: {fmtClock(session.loginTime)}</div>
          </div>
          <button onClick={onLogout} style={headerBtn}>Cerrar sesión</button>
        </div>
      </div>

      <div style={{flex:1,padding:"1.25rem",maxWidth:620,margin:"0 auto",width:"100%",boxSizing:"border-box"}}>
        {isOnBreak&&(
          <div style={banner(C.successBg,C.successBorder)}>
            <div style={{fontSize:16,fontWeight:600,color:C.success,marginBottom:4}}>Es hora de tu almuerzo 🍽️</div>
            <div style={{fontSize:13,color:C.success}}>Tenés hasta las {breakEnd}. ¡Que disfrutes!</div>
          </div>
        )}
        {isBreakSoon&&(
          <div style={banner(C.warningBg,C.warningBorder)}>
            <div style={{fontSize:14,fontWeight:600,color:C.warning}}>Tu almuerzo comienza en menos de 15 minutos ⏰</div>
            <div style={{fontSize:12,color:C.warning,marginTop:4}}>Preparate para salir a las {session.breakStart}</div>
          </div>
        )}

        <div style={{...card,marginBottom:"1.25rem"}}>
          <div style={sectionTitle}>Tu jornada de hoy · {todayES()}</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:10}}>
            {[{l:"Entrada",v:session.startTime},{l:"Salida",v:session.endTime},{l:"Horas",v:`${wH}h`},{l:"Almuerzo",v:`${session.lunchMins}m`}].map(({l,v})=>(
              <div key={l} style={metric}>
                <div style={{fontSize:11,color:C.textSec,marginBottom:4,fontWeight:500}}>{l}</div>
                <div style={{fontSize:20,fontWeight:600,color:C.gray900}}>{v}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={card}>
          <div style={sectionTitle}>Almuerzo asignado</div>
          {session.breakAssigned&&session.breakStart?(
            <div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12,marginBottom:"1rem"}}>
                {[{l:"Inicio",v:session.breakStart},{l:"Fin",v:breakEnd},{l:"Duración",v:`${session.lunchMins} min`}].map(({l,v})=>(
                  <div key={l} style={{...metric,background:isOnBreak?C.successBg:C.bgSecondary,border:`1px solid ${isOnBreak?C.successBorder:C.border}`,textAlign:"center"}}>
                    <div style={{fontSize:11,color:isOnBreak?C.success:C.textSec,marginBottom:4,fontWeight:500}}>{l}</div>
                    <div style={{fontSize:26,fontWeight:700,color:isOnBreak?C.success:C.gray900}}>{v}</div>
                  </div>
                ))}
              </div>
              <div style={{fontSize:12,color:C.textTer,paddingTop:"0.75rem",borderTop:`1px solid ${C.border}`}}>
                Horario optimizado para minimizar el impacto en la cobertura del equipo
              </div>
            </div>
          ):(
            <BreakCountdown minsUntil={minsUntil} progress={progress}/>
          )}
        </div>
      </div>
    </div>
  );
}
