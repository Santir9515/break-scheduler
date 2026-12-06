import { C, card } from "../../theme";
import { fmtClock } from "../../lib/time";

// Reasignaciones de break generadas al finalizar sesiones
export default function AlertsTab({alerts}) {
  return (
    <div>
      <div style={{marginBottom:"1rem"}}>
        <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Alertas</div>
        <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Notificaciones de reasignación de breaks y eventos importantes.</div>
      </div>
      {alerts.length===0?(
        <div style={{...card,textAlign:"center",padding:"3rem",color:C.textTer}}>
          <div style={{fontSize:32,marginBottom:8}}>✅</div>
          <div style={{fontWeight:600}}>Sin alertas pendientes</div>
        </div>
      ):(
        <div style={card}>
          {alerts.map((a,i)=>(
            <div key={a.id||i} style={{padding:"12px 0",borderBottom:i<alerts.length-1?`1px solid ${C.border}`:"none"}}>
              <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}>
                <span style={{fontSize:13,fontWeight:600,color:C.gray900}}>
                  {a.type==="reassignment"?"🔄 Break reasignado":"⚠ Alerta"}
                </span>
                <span style={{fontSize:11,color:C.textTer}}>{fmtClock(a.timestamp)}</span>
              </div>
              {a.type==="reassignment"&&(
                <div style={{fontSize:12,color:C.textSec}}>
                  <strong>{a.leaving}</strong> finalizó su sesión. Breaks reasignados: {a.changed?.map(c=>`${c.name} → ${c.breakStart}`).join(", ")}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
