import { card, btn, tH, tD, tdBase, tdEmpty, badge } from "../../theme";
import { t2m, nowMins, todayES, breakEndOf, fmtClock } from "../../lib/time";

function SessionRow({s,onReassign,onEnd}) {
  const minsLogged=Math.floor((Date.now()-new Date(s.loginTime))/60000);
  const nm=nowMins();
  const isOnBreak=s.breakStart&&t2m(s.breakStart)<=nm&&nm<t2m(s.breakStart)+s.lunchMins;
  const minsLeft=!s.breakAssigned?Math.max(0,30-minsLogged):null;
  return (
    <tr>
      <td className={`${tD} font-semibold`}>{s.name}</td>
      <td className={`${tdBase} text-[12px] text-muted`}>{s.dni}</td>
      <td className={`${tdBase} text-[12px] text-muted`}>{s.startTime}–{s.endTime}</td>
      <td className={`${tdBase} text-[12px] text-ink`}>{fmtClock(s.loginTime)} <span className="text-faint">({minsLogged}m)</span></td>
      <td className={tD}>
        {s.breakAssigned&&s.breakStart
          ?<span className={`text-[12px] font-medium ${isOnBreak?"text-warning":"text-ink"}`}>{s.breakStart}–{breakEndOf(s.breakStart,s.lunchMins)}</span>
          :s.breakMissed
            ?<span className="text-[12px] text-danger" title="Entró cuando ya había pasado su ventana de almuerzo">Sin horario posible</span>
            :<span className="text-[12px] text-faint">{minsLeft!=null?`~${minsLeft}m para asignar`:"Pendiente"}</span>}
      </td>
      <td className={tD}><span className={badge(isOnBreak?"warning":s.breakAssigned?"success":s.breakMissed?"danger":"info")}>{isOnBreak?"En almuerzo":s.breakAssigned?"Activo":s.breakMissed?"Sin break":"Esperando break"}</span></td>
      <td className={tD}>
        <div className="flex gap-1.5">
          <button onClick={()=>onReassign(s.id)} className={btn("","sm")}>Reasignar</button>
          <button onClick={()=>onEnd(s.id)} className={btn("danger","sm")}>Finalizar</button>
        </div>
      </td>
    </tr>
  );
}

export default function SessionsTab({activeSessions,onReassign,onEnd}) {
  return (
    <div>
      <div className="mb-4">
        <div className="text-[15px] font-semibold text-ink">Sesiones activas — {todayES()}</div>
        <div className="text-[12px] text-muted mt-0.75">Refresco automático cada 10 segundos · Al finalizar una sesión los breaks se reasignan automáticamente</div>
      </div>
      <div className={card}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse min-w-[720px]">
            <thead><tr>{["Asesor","Legajo","Jornada","Login","Break","Estado",""].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
            <tbody>
              {activeSessions.length===0
                ?<tr><td colSpan={7} className={tdEmpty}>Sin sesiones activas en este momento</td></tr>
                :activeSessions.map(s=><SessionRow key={s.id} s={s} onReassign={onReassign} onEnd={onEnd}/>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
