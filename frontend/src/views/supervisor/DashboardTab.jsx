import { card, metric, btn } from "../../theme";
import { WEEK_DAYS, todayES, capitalize } from "../../lib/time";
import ComplianceChart from "./ComplianceChart";
import CoverageTables from "./CoverageTables";
import UpcomingCoverage from "./UpcomingCoverage";

const scheduledOn = (weekly,day) => Object.values(weekly).filter(w=>w[day]&&w[day]!=="OFF").length;
const offOn = (weekly,day) => Object.values(weekly).filter(w=>w[day]==="OFF").length;
const levelText = {danger:"text-danger",warning:"text-warning",success:"text-success"};

export default function DashboardTab({weekly,selectedDay,onSelectDay,coverage,activeCount,upcoming=[]}) {
  const {isViewingToday,below100,above110,avgComp,chartData,suggestions}=coverage;
  const hasWeekly=Object.keys(weekly).length>0;

  const metrics=[
    {l:isViewingToday?"Logueados ahora":"Programados",v:isViewingToday?activeCount:scheduledOn(weekly,selectedDay),c:null},
    {l:"Cumplimiento promedio",v:avgComp!=null?`${avgComp}%`:"—",c:avgComp==null?null:avgComp<100?"danger":avgComp>110?"warning":"success"},
    {l:"Bajo 100%",v:below100.length,c:below100.length>0?"danger":"success"},
    {l:"Sobre 110%",v:above110.length,c:above110.length>0?"warning":"success"},
  ];

  return (
    <div>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <span className="text-[12px] text-muted font-medium">Día:</span>
        {WEEK_DAYS.map(d=>{
          const dayCount=scheduledOn(weekly,d);
          const selected=selectedDay===d;
          return (
            <button key={d} onClick={()=>onSelectDay(d)} className={`${btn(selected?"yellow":"","pill")} relative`}>
              {capitalize(d)}
              {dayCount>0&&<span className={`text-[9px] ml-1 ${selected?"text-ink-soft":"text-faint"}`}>({dayCount})</span>}
              {d===todayES()&&<span className="text-[9px] ml-0.5 text-yellow">●</span>}
            </button>
          );
        })}
        <div className="ml-auto flex items-center gap-2">
          {hasWeekly&&!isViewingToday&&(
            <span className="text-[11px] text-faint bg-yellow-light py-0.75 px-2 rounded border border-yellow-line">
              📅 Vista planificada
            </span>
          )}
        </div>
      </div>

      {!isViewingToday&&hasWeekly&&(
        <div className="bg-yellow-light border border-yellow-line rounded-lg py-2 px-3 mb-4 text-[12px] text-ink-soft">
          📊 <strong>Vista de planificación</strong> — mostrando cobertura esperada para <strong>{selectedDay}</strong> según jornadas cargadas ({scheduledOn(weekly,selectedDay)} asesores programados · {offOn(weekly,selectedDay)} francos). Las sesiones activas son de hoy ({todayES()}) y no aplican para este día.
        </div>
      )}

      <div className="grid grid-cols-4 gap-3 mb-6">
        {metrics.map(({l,v,c})=>(
          <div key={l} className={metric}>
            <div className="text-[11px] text-muted mb-1.5 font-medium">{l}</div>
            <div className={`text-[26px] font-bold ${c?levelText[c]:"text-ink"}`}>{v}</div>
          </div>
        ))}
      </div>

      {isViewingToday&&<UpcomingCoverage campaigns={upcoming}/>}

      <div className={`${card} mb-6`}>
        <div className="text-[14px] font-semibold mb-4 text-ink">Curva de cumplimiento — {selectedDay}</div>
        {chartData.length===0
          ?<div className="text-center text-faint py-12 text-[13px]">Cargá el requerido en Configuración para ver la curva</div>
          :<ComplianceChart data={chartData} isViewingToday={isViewingToday} showPlanned={isViewingToday&&hasWeekly}/>}
      </div>

      {/* Hoy los cupos van en "Próximas 2 horas" (proyectados); las tablas son para planificar otros días */}
      {!isViewingToday&&<CoverageTables below100={below100} above110={above110} isViewingToday={false}
        suggestions={suggestions} selectedDay={selectedDay}/>}
    </div>
  );
}
