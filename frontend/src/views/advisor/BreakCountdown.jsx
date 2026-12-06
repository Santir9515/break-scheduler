import { C } from "../../theme";

const R = 48, LEN = 2*Math.PI*R;

// Cuenta regresiva circular hasta que se asigna el almuerzo
export default function BreakCountdown({minsUntil,progress}) {
  return (
    <div style={{textAlign:"center",padding:"1.5rem 0"}}>
      <div style={{position:"relative",display:"inline-flex",alignItems:"center",justifyContent:"center",marginBottom:"1rem"}}>
        <svg width="110" height="110" viewBox="0 0 110 110">
          <circle cx="55" cy="55" r={R} fill="none" stroke={C.bgTertiary} strokeWidth="6"/>
          <circle cx="55" cy="55" r={R} fill="none" stroke={C.yellow} strokeWidth="6"
            strokeDasharray={`${LEN*progress/100} ${LEN}`}
            strokeLinecap="round" strokeDashoffset={LEN*0.25}
            style={{transition:"stroke-dasharray 1s ease"}}/>
        </svg>
        <div style={{position:"absolute",textAlign:"center"}}>
          <div style={{fontSize:26,fontWeight:700,color:C.gray900}}>{minsUntil}</div>
          <div style={{fontSize:10,color:C.textSec}}>min</div>
        </div>
      </div>
      <div style={{fontSize:14,fontWeight:600,marginBottom:6,color:C.gray900}}>
        {minsUntil===0?"Asignando tu break...":"Tiempo para asignación"}
      </div>
      <div style={{fontSize:12,color:C.textSec}}>El sistema asigna tu almuerzo 30 minutos después del login</div>
    </div>
  );
}
