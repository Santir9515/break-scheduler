import { card, cardBox } from "../../theme";
import { fmtWhen } from "../../lib/time";
import { cuposText } from "../../lib/cupos";

// Qué pasó con la sesión que provocó la reasignación (las alertas viejas no traen reason)
const WHY = {
  logout: "cerró su sesión",
  supervisor: "fue desconectado/a por un supervisor",
  auto: "superó su horario de salida y el sistema cerró la sesión",
};

// Avisos para el supervisor: reasignaciones, asesores sin break y cobertura fuera de rango (el más reciente arriba)
export default function AlertsTab({alerts}) {
  alerts=[...alerts].reverse();
  return (
    <div>
      <div className="mb-4">
        <div className="text-[15px] font-semibold text-ink">Alertas</div>
        <div className="text-[12px] text-muted mt-0.75">Cobertura fuera de rango en las próximas 2 horas, reasignaciones de breaks y asesores sin horario de break de los últimos 30 días (también los de cuando no tenías la pantalla abierta).</div>
      </div>
      {alerts.length===0?(
        <div className={`${cardBox} text-center p-12 text-faint`}>
          <div className="text-[32px] mb-2">✅</div>
          <div className="font-semibold">Sin alertas</div>
        </div>
      ):(
        <div className={card}>
          {alerts.map((a,i)=>(
            <div key={a.id||i} className={`py-3 ${i<alerts.length-1?"border-b border-line":""}`}>
              <div className="flex justify-between mb-1">
                <span className="text-[13px] font-semibold text-ink">
                  {a.type==="reassignment"?"🔄 Break reasignado":a.type==="missed"?"⚠ Sin horario de break"
                    :a.type==="coverage"?(a.cupos?.kind==="deficit"?"📉 Debajo del objetivo":"📈 Exceso de asesores"):"⚠ Alerta"}
                </span>
                <span className="text-[11px] text-faint">{fmtWhen(a.timestamp)}</span>
              </div>
              {a.type==="reassignment"&&(
                <div className="text-[12px] text-muted">
                  <strong>{a.leaving}</strong> {WHY[a.reason]||"finalizó su sesión"}. Breaks reasignados: {a.changed?.map(c=>`${c.name} → ${c.breakStart}`).join(", ")}
                </div>
              )}
              {a.type==="coverage"&&(
                <div className="text-[12px] text-muted">
                  Intervalo <strong>{a.interval}</strong>{a.date?` del ${a.date.slice(8,10)}/${a.date.slice(5,7)}`:""}: {a.projected} proyectados para {a.required} requeridos ({a.pct}%). {cuposText(a.cupos)}.
                </div>
              )}
              {a.type==="missed"&&(
                <div className="text-[12px] text-muted">
                  <strong>{a.name}</strong> (jornada {a.start}–{a.end}) entró cuando ya había pasado su ventana de almuerzo: no se le asignó break.
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
