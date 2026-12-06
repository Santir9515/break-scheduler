import { useState } from "react";
import { C, btn, inp, overlay } from "../theme";
import { lunchFor } from "../lib/time";

const box = {background:C.white,borderRadius:12,padding:"2rem",width:"100%",boxShadow:"0 20px 60px rgba(0,0,0,0.3)"};
const label = {fontSize:12,color:C.textSec,marginBottom:4,fontWeight:500};

// Al entrar, el asesor confirma (o corrige) su jornada de hoy; si hoy es franco se le avisa
export default function ScheduleConfirmModal({user, todaySchedule, onConfirm, onClose}) {
  const [start, setStart] = useState(todaySchedule?.start || user.startTime || "");
  const [end, setEnd]     = useState(todaySchedule?.end   || user.endTime   || "");
  const lunch = start && end ? lunchFor(start, end) : 0;

  if (todaySchedule === "OFF") return (
    <div style={overlay}>
      <div style={{...box,maxWidth:400,textAlign:"center"}}>
        <div style={{fontSize:40,marginBottom:12}}>😴</div>
        <div style={{fontSize:18,fontWeight:600,marginBottom:8,color:C.gray900}}>Hoy es tu día de franco</div>
        <div style={{fontSize:13,color:C.textSec,marginBottom:"1.5rem"}}>Según la planificación semanal, hoy no tenés jornada asignada.</div>
        <div style={{display:"flex",gap:8,justifyContent:"center"}}>
          <button onClick={()=>onConfirm(start||user.startTime, end||user.endTime)} style={{...btn(),fontSize:13}}>Igual estoy trabajando</button>
          <button onClick={onClose} style={{...btn("primary"),fontSize:13}}>Entendido</button>
        </div>
      </div>
    </div>
  );

  const differs = todaySchedule && (start!==todaySchedule.start || end!==todaySchedule.end);
  return (
    <div style={overlay}>
      <div style={{...box,maxWidth:440}}>
        <div style={{fontSize:17,fontWeight:600,marginBottom:4,color:C.gray900}}>Confirmá tu jornada de hoy</div>
        <div style={{fontSize:12,color:C.textSec,marginBottom:"1.5rem"}}>
          Si tu horario cambió respecto a la planificación, modificalo acá. El sistema usará estos datos para asignar tu break.
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
          <div>
            <div style={label}>Entrada</div>
            <input type="time" value={start} onChange={e=>setStart(e.target.value)} style={inp}/>
          </div>
          <div>
            <div style={label}>Salida</div>
            <input type="time" value={end} onChange={e=>setEnd(e.target.value)} style={inp}/>
          </div>
        </div>
        {start&&end&&(
          <div style={{background:C.yellowLight,border:`1px solid ${C.yellowBorder}`,borderRadius:6,padding:"8px 12px",fontSize:12,marginBottom:"1.25rem",color:C.gray700}}>
            Jornada: {start} → {end} · Almuerzo asignado: <strong>{lunch} min</strong>
            {differs&&(
              <span style={{color:C.warning,marginLeft:8}}>⚠ Diferente a la planificación ({todaySchedule.start}–{todaySchedule.end})</span>
            )}
          </div>
        )}
        <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
          <button onClick={onClose} style={{...btn(),fontSize:13}}>Cancelar</button>
          <button onClick={()=>onConfirm(start,end)} disabled={!start||!end}
            style={{...btn("yellow"),fontSize:13,opacity:start&&end?1:0.5}}>
            Confirmar y entrar
          </button>
        </div>
      </div>
    </div>
  );
}
