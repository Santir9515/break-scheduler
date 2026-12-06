import { useState } from "react";
import { btn, inp, overlay } from "../theme";
import { lunchFor } from "../lib/time";

const box = "bg-white rounded-xl p-8 w-full shadow-[0_20px_60px_rgba(0,0,0,0.3)]";
const label = "text-[12px] text-muted mb-1 font-medium";

// Al entrar, el asesor confirma (o corrige) su jornada de hoy; si hoy es franco se le avisa
export default function ScheduleConfirmModal({user, todaySchedule, onConfirm, onClose}) {
  const [start, setStart] = useState(todaySchedule?.start || user.startTime || "");
  const [end, setEnd]     = useState(todaySchedule?.end   || user.endTime   || "");
  const lunch = start && end ? lunchFor(start, end) : 0;

  if (todaySchedule === "OFF") return (
    <div className={overlay}>
      <div className={`${box} max-w-[464px] text-center`}>
        <div className="text-[40px] mb-3">😴</div>
        <div className="text-[18px] font-semibold mb-2 text-ink">Hoy es tu día de franco</div>
        <div className="text-[13px] text-muted mb-6">Según la planificación semanal, hoy no tenés jornada asignada.</div>
        <div className="flex gap-2 justify-center">
          <button onClick={()=>onConfirm(start||user.startTime, end||user.endTime)} className={btn()}>Igual estoy trabajando</button>
          <button onClick={onClose} className={btn("primary")}>Entendido</button>
        </div>
      </div>
    </div>
  );

  const differs = todaySchedule && (start!==todaySchedule.start || end!==todaySchedule.end);
  return (
    <div className={overlay}>
      <div className={`${box} max-w-[504px]`}>
        <div className="text-[17px] font-semibold mb-1 text-ink">Confirmá tu jornada de hoy</div>
        <div className="text-[12px] text-muted mb-6">
          Si tu horario cambió respecto a la planificación, modificalo acá. El sistema usará estos datos para asignar tu break.
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <div className={label}>Entrada</div>
            <input type="time" value={start} onChange={e=>setStart(e.target.value)} className={inp}/>
          </div>
          <div>
            <div className={label}>Salida</div>
            <input type="time" value={end} onChange={e=>setEnd(e.target.value)} className={inp}/>
          </div>
        </div>
        {start&&end&&(
          <div className="bg-yellow-light border border-yellow-line rounded-md py-2 px-3 text-[12px] mb-5 text-ink-soft">
            Jornada: {start} → {end} · Almuerzo asignado: <strong>{lunch} min</strong>
            {differs&&(
              <span className="text-warning ml-2">⚠ Diferente a la planificación ({todaySchedule.start}–{todaySchedule.end})</span>
            )}
          </div>
        )}
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className={btn()}>Cancelar</button>
          <button onClick={()=>onConfirm(start,end)} disabled={!start||!end}
            className={`${btn("yellow")} ${start&&end?"":"opacity-50"}`}>
            Confirmar y entrar
          </button>
        </div>
      </div>
    </div>
  );
}
