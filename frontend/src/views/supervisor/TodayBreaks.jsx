import { C, card, btn, tH, tD, badgeStyle } from "../../theme";
import { todayES, breakEndOf } from "../../lib/time";
import { breakImpacts } from "../../lib/coverage";
import { exportToExcel } from "../../lib/excel";
import { useSort } from "../../hooks/useSort";

const exportRows = sessions => sessions.map(s=>({
  "Asesor":         s.name,
  "Legajo":         s.dni,
  "Entrada":        s.startTime,
  "Salida":         s.endTime,
  "Almuerzo (min)": s.lunchMins,
  "Break inicio":   s.breakStart||"Pendiente",
  "Break fin":      s.breakStart?breakEndOf(s.breakStart,s.lunchMins):"Pendiente",
  "Estado":         s.breakAssigned?"Asignado":"Pendiente",
}));

// Breaks de las sesiones activas de hoy, con el impacto de cada uno en la cobertura
export default function TodayBreaks({activeSessions,required,onReassign}) {
  const {sorted,thProps,icon}=useSort(activeSessions,"breakStart");
  const today=todayES();

  return (
    <div>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"1rem",flexWrap:"wrap",gap:8}}>
        <div>
          <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Gestión de breaks — {today}</div>
          <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Al finalizar una sesión anticipada los breaks pendientes se reasignan automáticamente.</div>
        </div>
        {sorted.length>0&&(
          <button onClick={()=>exportToExcel(exportRows(sorted),`breaks_${today}.xlsx`)} style={{...btn("yellow"),fontSize:12}}>
            📥 Exportar Excel
          </button>
        )}
      </div>
      <div style={card}>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",minWidth:640}}>
            <thead><tr style={{background:C.bgSecondary}}>
              <th {...thProps("name",tH)}>Asesor{icon("name")}</th>
              <th {...thProps("startTime",tH)}>Jornada{icon("startTime")}</th>
              <th {...thProps("lunchMins",tH)}>Almuerzo{icon("lunchMins")}</th>
              <th {...thProps("breakStart",tH)}>Inicio{icon("breakStart")}</th>
              <th style={tH}>Fin</th>
              <th style={tH}>Impacto</th>
              <th style={tH}></th>
            </tr></thead>
            <tbody>
              {sorted.length===0?(
                <tr><td colSpan={7} style={{...tD,textAlign:"center",color:C.textTer,padding:"2rem"}}>Sin sesiones activas hoy</td></tr>
              ):sorted.map(s=>{
                const impacts=breakImpacts(s,activeSessions,required?.[s.day||today]||{});
                return (
                  <tr key={s.id}>
                    <td style={{...tD,fontWeight:600}}>{s.name}</td>
                    <td style={{...tD,fontSize:12,color:C.textSec}}>{s.startTime}–{s.endTime}</td>
                    <td style={{...tD,fontSize:12}}>{s.lunchMins} min</td>
                    <td style={tD}>{s.breakStart||"—"}</td>
                    <td style={tD}>{s.breakStart?breakEndOf(s.breakStart,s.lunchMins):"—"}</td>
                    <td style={tD}>{s.breakStart
                      ?<span style={badgeStyle(impacts?"danger":"success")}>{impacts?"Impacta":"Sin impacto"}</span>
                      :<span style={badgeStyle("warning")}>Pendiente</span>}
                    </td>
                    <td style={tD}><button onClick={()=>onReassign(s.id)} style={{...btn(),fontSize:11}}>Reasignar</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
