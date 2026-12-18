import { card, tH, tD, tdBase } from "../../theme";
import { cuposText, cuposShort } from "../../lib/cupos";

const tone = c => !c?"text-success":c.kind==="deficit"?"text-danger":"text-warning";

// Próximas 2 horas: cobertura proyectada (logueados, breaks y los que todavía no entraron) y cupos sugeridos.
// La calcula el servidor cada minuto; en horario de ingresos cambia si alguien no entra a su hora.
export default function UpcomingCoverage({campaigns}) {
  const rows=campaigns.flatMap(c=>c.intervals.map(iv=>({...iv,campaignId:c.campaignId})));
  const many=campaigns.length>1;
  return (
    <div className={`${card} mb-6`}>
      <div className="text-[14px] font-semibold text-ink">Próximas 2 horas</div>
      <div className="text-[12px] text-muted mt-0.75 mb-3">
        Proyección con los logueados, sus breaks y los que todavía no entraron. Sin penalidad entre 90% y 110%; objetivo 100%.
      </div>
      {rows.length===0
        ?<div className="text-[13px] text-faint">Sin asesores ni requerido para las próximas horas</div>
        :(
        <table className="w-full border-collapse">
          <thead><tr>{["Intervalo","Req.","Proyectados","%","Cupos","Sugerencia"].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(r=>(
            <tr key={`${r.campaignId}|${r.date}|${r.interval}`} className={r.current?"bg-yellow-light":""}>
              <td className={`${tD} font-semibold`}>{r.interval}{r.current&&<span className="text-[10px] text-muted ml-1">(ahora)</span>}{many&&<span className="text-[10px] text-faint ml-1">{r.campaignId||"general"}</span>}</td>
              <td className={`${tdBase} text-[12px] text-ink`}>{r.required||"—"}</td>
              <td className={`${tdBase} text-[12px] text-ink`}>{r.projected}</td>
              <td className={`${tdBase} text-[12px] ${tone(r.cupos)}`}>{r.pct!=null?`${r.pct}%`:"—"}</td>
              <td className={`${tdBase} text-[12px] font-semibold ${tone(r.cupos)}`}>{r.required?cuposShort(r.cupos):"—"}</td>
              <td className={`${tdBase} text-[12px] text-muted`}>{cuposText(r.cupos)||(r.required?"En objetivo":"")}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
