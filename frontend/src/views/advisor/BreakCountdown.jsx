import { C } from "../../theme";

const R = 48, LEN = 2*Math.PI*R;

// Cuenta regresiva circular hasta que se asigna el almuerzo
export default function BreakCountdown({minsUntil,progress}) {
  return (
    <div className="text-center py-6">
      <div className="relative inline-flex items-center justify-center mb-4">
        <svg width="110" height="110" viewBox="0 0 110 110">
          <circle cx="55" cy="55" r={R} fill="none" stroke={C.bgTertiary} strokeWidth="6"/>
          <circle cx="55" cy="55" r={R} fill="none" stroke={C.yellow} strokeWidth="6"
            strokeDasharray={`${LEN*progress/100} ${LEN}`}
            strokeLinecap="round" strokeDashoffset={LEN*0.25}
            className="transition-[stroke-dasharray] duration-1000 ease-[ease]"/>
        </svg>
        <div className="absolute text-center">
          <div className="text-[26px] font-bold text-ink">{minsUntil}</div>
          <div className="text-[10px] text-muted">min</div>
        </div>
      </div>
      <div className="text-[14px] font-semibold mb-1.5 text-ink">
        {minsUntil===0?"Asignando tu break...":"Tiempo para asignación"}
      </div>
      <div className="text-[12px] text-muted">El sistema asigna tu almuerzo 30 minutos después del login</div>
    </div>
  );
}
