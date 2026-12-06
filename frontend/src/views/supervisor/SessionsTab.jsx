import { C, card, btn, tH, tD, badgeStyle } from "../../theme";
import { t2m, nowMins, todayES, breakEndOf, fmtClock } from "../../lib/time";

function SessionRow({s,onReassign,onEnd}) {
  const minsLogged=Math.floor((Date.now()-new Date(s.loginTime))/60000);
  const nm=nowMins();
  const isOnBreak=s.breakStart&&t2m(s.breakStart)<=nm&&nm<t2m(s.breakStart)+s.lunchMins;
  const minsLeft=!s.breakAssigned?Math.max(0,30-minsLogged):null;
  return (
    <tr>
      <td style={{...tD,fontWeight:600}}>{s.name}</td>
      <td style={{...tD,fontSize:12,color:C.textSec}}>{s.dni}</td>
      <td style={{...tD,fontSize:12,color:C.textSec}}>{s.startTime}–{s.endTime}</td>
      <td style={{...tD,fontSize:12}}>{fmtClock(s.loginTime)} <span style={{color:C.textTer}}>({minsLogged}m)</span></td>
      <td style={tD}>
        {s.breakAssigned&&s.breakStart
          ?<span style={{fontSize:12,fontWeight:500,color:isOnBreak?C.warning:C.gray900}}>{s.breakStart}–{breakEndOf(s.breakStart,s.lunchMins)}</span>
          :<span style={{fontSize:12,color:C.textTer}}>{minsLeft!=null?`~${minsLeft}m para asignar`:"Pendiente"}</span>}
      </td>
      <td style={tD}><span style={badgeStyle(isOnBreak?"warning":s.breakAssigned?"success":"info")}>{isOnBreak?"En almuerzo":s.breakAssigned?"Activo":"Esperando break"}</span></td>
      <td style={tD}>
        <div style={{display:"flex",gap:6}}>
          <button onClick={()=>onReassign(s.id)} style={{...btn(),fontSize:11}}>Reasignar</button>
          <button onClick={()=>onEnd(s.id)} style={{...btn("danger"),fontSize:11}}>Finalizar</button>
        </div>
      </td>
    </tr>
  );
}

export default function SessionsTab({activeSessions,onReassign,onEnd}) {
  return (
    <div>
      <div style={{marginBottom:"1rem"}}>
        <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Sesiones activas — {todayES()}</div>
        <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Refresco automático cada 10 segundos · Al finalizar una sesión los breaks se reasignan automáticamente</div>
      </div>
      <div style={card}>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",minWidth:720}}>
            <thead><tr>{["Asesor","Legajo","Jornada","Login","Break","Estado",""].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
            <tbody>
              {activeSessions.length===0
                ?<tr><td colSpan={7} style={{...tD,textAlign:"center",color:C.textTer,padding:"2rem"}}>Sin sesiones activas en este momento</td></tr>
                :activeSessions.map(s=><SessionRow key={s.id} s={s} onReassign={onReassign} onEnd={onEnd}/>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
