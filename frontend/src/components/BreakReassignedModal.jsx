import { btn, metric, overlay } from "../theme";
import { breakEndOf } from "../lib/time";

// Aviso al asesor de que su almuerzo cambió de horario
export default function BreakReassignedModal({session,onClose}) {
  if (!session?.breakStart) return null;
  const breakEnd=breakEndOf(session.breakStart,session.lunchMins);
  return (
    <div className={overlay}>
      <div className="bg-white rounded-xl p-8 max-w-[484px] w-full shadow-[0_20px_60px_rgba(0,0,0,0.3)] text-center">
        <div className="size-17 rounded-full bg-yellow-light border-2 border-yellow-line flex items-center justify-center mx-auto mb-4 text-[28px]">
          🔔
        </div>
        <div className="text-[18px] font-semibold mb-2 text-ink">Tu almuerzo fue reasignado</div>
        <div className="text-[13px] text-muted mb-6">
          Debido a un cambio en el equipo, el sistema ajustó tu horario de almuerzo para mantener la cobertura.
        </div>
        <div className="grid grid-cols-2 gap-3 mb-6">
          {[["Nuevo inicio",session.breakStart],["Nuevo fin",breakEnd]].map(([l,v])=>(
            <div key={l} className={`${metric} text-center`}>
              <div className="text-[11px] text-muted mb-1">{l}</div>
              <div className="text-[28px] font-semibold text-ink">{v}</div>
            </div>
          ))}
        </div>
        <button onClick={onClose} className={btn("yellow","lg")}>Entendido</button>
      </div>
    </div>
  );
}
