import { C, card, metric, btn } from "../../theme";
import { WEEK_DAYS, todayES, capitalize } from "../../lib/time";
import ComplianceChart from "./ComplianceChart";
import CoverageTables from "./CoverageTables";

const scheduledOn = (weekly,day) => Object.values(weekly).filter(w=>w[day]&&w[day]!=="OFF").length;
const offOn = (weekly,day) => Object.values(weekly).filter(w=>w[day]==="OFF").length;
const levelColor = {danger:C.danger,warning:C.warning,success:C.success};

export default function DashboardTab({weekly,selectedDay,onSelectDay,coverage,activeCount}) {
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
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:"1rem",flexWrap:"wrap"}}>
        <span style={{fontSize:12,color:C.textSec,fontWeight:500}}>Día:</span>
        {WEEK_DAYS.map(d=>{
          const dayCount=scheduledOn(weekly,d);
          return (
            <button key={d} onClick={()=>onSelectDay(d)} style={{...btn(selectedDay===d?"yellow":""),padding:"4px 12px",fontSize:12,position:"relative"}}>
              {capitalize(d)}
              {dayCount>0&&<span style={{fontSize:9,marginLeft:4,color:selectedDay===d?C.gray700:C.textTer}}>({dayCount})</span>}
              {d===todayES()&&<span style={{fontSize:9,marginLeft:2,color:C.yellow}}>●</span>}
            </button>
          );
        })}
        <div style={{marginLeft:"auto",display:"flex",alignItems:"center",gap:8}}>
          {hasWeekly&&!isViewingToday&&(
            <span style={{fontSize:11,color:C.textTer,background:C.yellowLight,padding:"3px 8px",borderRadius:4,border:`1px solid ${C.yellowBorder}`}}>
              📅 Vista planificada
            </span>
          )}
        </div>
      </div>

      {!isViewingToday&&hasWeekly&&(
        <div style={{background:C.yellowLight,border:`1px solid ${C.yellowBorder}`,borderRadius:8,padding:"8px 12px",marginBottom:"1rem",fontSize:12,color:C.gray700}}>
          📊 <strong>Vista de planificación</strong> — mostrando cobertura esperada para <strong>{selectedDay}</strong> según jornadas cargadas ({scheduledOn(weekly,selectedDay)} asesores programados · {offOn(weekly,selectedDay)} francos). Las sesiones activas son de hoy ({todayES()}) y no aplican para este día.
        </div>
      )}

      <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:12,marginBottom:"1.5rem"}}>
        {metrics.map(({l,v,c})=>(
          <div key={l} style={metric}>
            <div style={{fontSize:11,color:C.textSec,marginBottom:6,fontWeight:500}}>{l}</div>
            <div style={{fontSize:26,fontWeight:700,color:c?levelColor[c]:C.gray900}}>{v}</div>
          </div>
        ))}
      </div>

      <div style={{...card,marginBottom:"1.5rem"}}>
        <div style={{fontSize:14,fontWeight:600,marginBottom:"1rem",color:C.gray900}}>Curva de cumplimiento — {selectedDay}</div>
        {chartData.length===0
          ?<div style={{textAlign:"center",color:C.textTer,padding:"3rem 0",fontSize:13}}>Cargá el requerido de Claro en Configuración para ver la curva</div>
          :<ComplianceChart data={chartData} isViewingToday={isViewingToday} showPlanned={isViewingToday&&hasWeekly}/>}
      </div>

      <CoverageTables below100={below100} above110={above110} isViewingToday={isViewingToday}
        suggestions={!isViewingToday?suggestions:null} selectedDay={selectedDay}/>
    </div>
  );
}
