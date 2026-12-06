import { card, btn, tH, tD, tdBase, tdEmpty, badge } from "../../theme";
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
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <div className="text-[15px] font-semibold text-ink">Gestión de breaks — {today}</div>
          <div className="text-[12px] text-muted mt-0.75">Al finalizar una sesión anticipada los breaks pendientes se reasignan automáticamente.</div>
        </div>
        {sorted.length>0&&(
          <button onClick={()=>exportToExcel(exportRows(sorted),`breaks_${today}.xlsx`)} className={btn("yellow","s12")}>
            📥 Exportar Excel
          </button>
        )}
      </div>
      <div className={card}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse min-w-[640px]">
            <thead><tr className="bg-page">
              <th {...thProps("name",tH)}>Asesor{icon("name")}</th>
              <th {...thProps("startTime",tH)}>Jornada{icon("startTime")}</th>
              <th {...thProps("lunchMins",tH)}>Almuerzo{icon("lunchMins")}</th>
              <th {...thProps("breakStart",tH)}>Inicio{icon("breakStart")}</th>
              <th className={tH}>Fin</th>
              <th className={tH}>Impacto</th>
              <th className={tH}></th>
            </tr></thead>
            <tbody>
              {sorted.length===0?(
                <tr><td colSpan={7} className={tdEmpty}>Sin sesiones activas hoy</td></tr>
              ):sorted.map(s=>{
                const impacts=breakImpacts(s,activeSessions,required?.[s.day||today]||{});
                return (
                  <tr key={s.id}>
                    <td className={`${tD} font-semibold`}>{s.name}</td>
                    <td className={`${tdBase} text-[12px] text-muted`}>{s.startTime}–{s.endTime}</td>
                    <td className={`${tdBase} text-[12px] text-ink`}>{s.lunchMins} min</td>
                    <td className={tD}>{s.breakStart||"—"}</td>
                    <td className={tD}>{s.breakStart?breakEndOf(s.breakStart,s.lunchMins):"—"}</td>
                    <td className={tD}>{s.breakStart
                      ?<span className={badge(impacts?"danger":"success")}>{impacts?"Impacta":"Sin impacto"}</span>
                      :<span className={badge("warning")}>Pendiente</span>}
                    </td>
                    <td className={tD}><button onClick={()=>onReassign(s.id)} className={btn("","sm")}>Reasignar</button></td>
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
