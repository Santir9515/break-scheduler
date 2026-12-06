import { useMemo } from "react";
import { card, metric, metricBox, headerBtn } from "../../theme";
import { t2m, workedMins, nowMins, todayES, breakEndOf, fmtClock } from "../../lib/time";
import { useToast } from "../../hooks/useToast";
import { useAdvisorSession } from "./useAdvisorSession";
import Toast from "../../components/Toast";
import Brand from "../../components/Brand";
import BreakReassignedModal from "../../components/BreakReassignedModal";
import BreakCountdown from "./BreakCountdown";

const sectionTitle = "text-[12px] text-muted mb-4 font-semibold uppercase tracking-[0.5px]";
const banner = "border-2 rounded-[10px] py-4 px-5 mb-4";

export default function AdvisorView({auth,onLogout,onChangePassword}) {
  const [toast,showToast]=useToast(6000);
  const {session,tick,reassigned,closeReassigned}=useAdvisorSession(auth.user,showToast);

  // Minutos que faltan para la asignación automática (se recalcula en cada ciclo de 30 s)
  const minsUntil=useMemo(()=>{
    if (!session||session.breakAssigned) return null;
    return Math.max(0,Math.ceil(30-(Date.now()-new Date(session.loginTime))/60000));
  },[session,tick]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!session) return <div className="p-8 text-center text-muted">Cargando sesión...</div>;

  const nm=nowMins();
  const breakEnd=session.breakStart?breakEndOf(session.breakStart,session.lunchMins):null;
  const bsm=session.breakStart?t2m(session.breakStart):null;
  const isOnBreak=bsm!=null&&nm>=bsm&&nm<bsm+session.lunchMins;
  const isBreakSoon=!isOnBreak&&bsm!=null&&bsm>nm&&bsm-nm<=15;
  const wH=(workedMins(session.startTime,session.endTime)/60).toFixed(1);
  const progress=session.breakAssigned?100:Math.min(100,Math.round(((30-(minsUntil||30))/30)*100));

  return (
    <div className="min-h-screen flex flex-col text-ink bg-page">
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}
      {reassigned&&<BreakReassignedModal session={session} onClose={closeReassigned}/>}

      {/* Encabezado: en el celular va en dos filas (marca y hora / asesor y botones); desde 640 px, en una */}
      <div className="bg-ink text-white flex flex-wrap items-center gap-x-4 gap-y-2.5 py-3 px-4 sm:py-3.5 sm:px-5">
        <div className="flex items-center gap-3.5 min-w-0">
          <Brand/>
        </div>
        <div className="text-right ml-auto sm:order-3 sm:ml-0">
          <div className="text-[18px] font-semibold text-yellow leading-tight">{fmtClock(new Date())}</div>
          <div className="text-[11px] text-white/60">Login: {fmtClock(session.loginTime)}</div>
        </div>
        <div className="flex items-center gap-2.5 min-w-0 order-3 sm:order-2 sm:ml-auto">
          <div className="size-8.5 shrink-0 rounded-full bg-yellow flex items-center justify-center text-[12px] font-semibold text-ink">
            {session.name.split(" ").map(n=>n[0]).slice(0,2).join("")}
          </div>
          <div className="min-w-0">
            <div className="font-medium text-[13px] truncate">{session.name}</div>
            <div className="text-[11px] text-white/60">Legajo {session.dni}</div>
          </div>
        </div>
        <div className="flex gap-2 order-4 ml-auto">
          {onChangePassword&&<button onClick={onChangePassword} className={`${headerBtn} whitespace-nowrap`}>Mi contraseña</button>}
          <button onClick={onLogout} className={`${headerBtn} whitespace-nowrap`}>Cerrar sesión</button>
        </div>
      </div>

      <div className="flex-1 p-4 sm:p-5 max-w-[620px] mx-auto w-full">
        {isOnBreak&&(
          <div className={`${banner} bg-success-bg border-success-line`}>
            <div className="text-[16px] font-semibold text-success mb-1">Es hora de tu almuerzo 🍽️</div>
            <div className="text-[13px] text-success">Tenés hasta las {breakEnd}. ¡Que disfrutes!</div>
          </div>
        )}
        {isBreakSoon&&(
          <div className={`${banner} bg-warning-bg border-warning-line`}>
            <div className="text-[14px] font-semibold text-warning">Tu almuerzo comienza en menos de 15 minutos ⏰</div>
            <div className="text-[12px] text-warning mt-1">Preparate para salir a las {session.breakStart}</div>
          </div>
        )}

        <div className={`${card} mb-5`}>
          <div className={sectionTitle}>Tu jornada de hoy · {todayES()}</div>
          <div className="grid grid-cols-4 gap-2.5">
            {[{l:"Entrada",v:session.startTime},{l:"Salida",v:session.endTime},{l:"Horas",v:`${wH}h`},{l:"Almuerzo",v:`${session.lunchMins}m`}].map(({l,v})=>(
              <div key={l} className={metric}>
                <div className="text-[11px] text-muted mb-1 font-medium">{l}</div>
                <div className="text-[20px] font-semibold text-ink">{v}</div>
              </div>
            ))}
          </div>
        </div>

        <div className={card}>
          <div className={sectionTitle}>Almuerzo asignado</div>
          {session.breakAssigned&&session.breakStart?(
            <div>
              <div className="grid grid-cols-3 gap-3 mb-4">
                {[{l:"Inicio",v:session.breakStart},{l:"Fin",v:breakEnd},{l:"Duración",v:`${session.lunchMins} min`}].map(({l,v})=>(
                  <div key={l} className={`${metricBox} border text-center ${isOnBreak?"bg-success-bg border-success-line":"bg-page border-line"}`}>
                    <div className={`text-[11px] mb-1 font-medium ${isOnBreak?"text-success":"text-muted"}`}>{l}</div>
                    <div className={`text-[26px] font-bold ${isOnBreak?"text-success":"text-ink"}`}>{v}</div>
                  </div>
                ))}
              </div>
              <div className="text-[12px] text-faint pt-3 border-t border-line">
                Horario optimizado para minimizar el impacto en la cobertura del equipo
              </div>
            </div>
          ):session.breakMissed?(
            <div className="text-center py-6">
              <div className="text-[14px] font-semibold mb-1.5 text-ink">Sin horario de almuerzo para esta jornada</div>
              <div className="text-[12px] text-muted">Entraste cuando ya había pasado el horario posible de tu almuerzo. Consultalo con tu supervisor.</div>
            </div>
          ):(
            <BreakCountdown minsUntil={minsUntil} progress={progress}/>
          )}
        </div>
      </div>
    </div>
  );
}
