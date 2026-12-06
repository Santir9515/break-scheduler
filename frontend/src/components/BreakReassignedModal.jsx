import { C, btn, metric, overlay } from "../theme";
import { breakEndOf } from "../lib/time";

// Aviso al asesor de que su almuerzo cambió de horario
export default function BreakReassignedModal({session,onClose}) {
  if (!session?.breakStart) return null;
  const breakEnd=breakEndOf(session.breakStart,session.lunchMins);
  return (
    <div style={overlay}>
      <div style={{background:C.white,borderRadius:12,padding:"2rem",maxWidth:420,width:"100%",boxShadow:"0 20px 60px rgba(0,0,0,0.3)",textAlign:"center"}}>
        <div style={{width:64,height:64,borderRadius:"50%",background:C.yellowLight,border:`2px solid ${C.yellowBorder}`,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 1rem",fontSize:28}}>
          🔔
        </div>
        <div style={{fontSize:18,fontWeight:600,marginBottom:8,color:C.gray900}}>Tu almuerzo fue reasignado</div>
        <div style={{fontSize:13,color:C.textSec,marginBottom:"1.5rem"}}>
          Debido a un cambio en el equipo, el sistema ajustó tu horario de almuerzo para mantener la cobertura.
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:"1.5rem"}}>
          {[["Nuevo inicio",session.breakStart],["Nuevo fin",breakEnd]].map(([l,v])=>(
            <div key={l} style={{...metric,textAlign:"center"}}>
              <div style={{fontSize:11,color:C.textSec,marginBottom:4}}>{l}</div>
              <div style={{fontSize:28,fontWeight:600,color:C.gray900}}>{v}</div>
            </div>
          ))}
        </div>
        <button onClick={onClose} style={{...btn("yellow"),padding:"10px 32px",fontSize:14}}>Entendido</button>
      </div>
    </div>
  );
}
