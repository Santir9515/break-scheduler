import { card, tH, tD, tdBase, badge } from "../../theme";

// Tabla de intervalos (déficit o exceso); tone es la clase de color de la columna de ajuste
function IntervalTable({title,emptyText,tone,rows,adjustLabel,adjust}) {
  return (
    <div className={card}>
      <div className={`text-[13px] font-semibold mb-3 ${tone}`}>{title}</div>
      {rows.length===0
        ?<div className="text-[13px] text-faint">{emptyText}</div>
        :(
        <div className="max-h-[220px] overflow-y-auto">
          <table className="w-full border-collapse">
            <thead><tr>{["Intervalo","Activos","Req.",adjustLabel,"%"].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(d=>(
              <tr key={d.interval}>
                <td className={`${tD} font-semibold`}>{d.interval}</td>
                <td className={`${tdBase} text-[12px] text-ink`}>{d.active}</td>
                <td className={`${tdBase} text-[12px] text-ink`}>{d.required}</td>
                <td className={`${tdBase} text-[12px] font-semibold ${tone}`}>{adjust(d)}</td>
                <td className={`${tdBase} text-[12px] ${tone}`}>{d.compliance}%</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Sugerencias de corrimiento de horario para un día futuro con déficit
function ShiftSuggestions({shifts,selectedDay}) {
  return (
    <div className={`${card} mt-4 border-l-4 border-l-info`}>
      <div className="text-[13px] font-semibold text-info mb-1">
        💡 Sugerencias de cambio de jornada para {selectedDay}
      </div>
      <div className="text-[12px] text-muted mb-3">
        Estos asesores pueden desplazar su horario (misma cantidad de horas) para mejorar la cobertura en los intervalos en riesgo.
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse min-w-[500px]">
          <thead><tr>{["Asesor","Horario actual","Horario sugerido","Ajuste","Almuerzo"].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
          <tbody>
            {shifts.map((s,i)=>{
              const earlier=s.shift.startsWith("-");
              return (
                <tr key={i} className={i%2===0?"bg-page":"bg-transparent"}>
                  <td className={`${tdBase} font-semibold text-[12px] text-ink`}>{s.advisor}</td>
                  <td className={`${tdBase} text-[12px] text-muted`}>{s.current}</td>
                  <td className={`${tdBase} text-[12px] font-semibold text-info`}>{s.proposed}</td>
                  <td className={`${tdBase} text-[12px] text-ink`}>
                    <span className={badge(earlier?"warning":"info")}>
                      {earlier?`Adelantar ${s.shift.replace("-","")} hs`:`Retrasar ${s.shift.replace("+","")} hs`}
                    </span>
                  </td>
                  <td className={`${tdBase} text-[12px] text-ink`}>{s.lunchMins} min</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-faint mt-2">
        * Sugerencias automáticas basadas en cobertura. Confirmar con el asesor antes de aplicar.
      </div>
    </div>
  );
}

export default function CoverageTables({below100,above110,isViewingToday,suggestions,selectedDay}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <IntervalTable title={isViewingToday?"Cupos extra sugeridos":"Intervalos con déficit"} emptyText="Sin intervalos en riesgo ✓"
          tone="text-danger" rows={below100} adjustLabel="Extras" adjust={d=>`+${d.required-d.active}`}/>
        <IntervalTable title={isViewingToday?"Desconexiones sugeridas":"Intervalos con exceso"} emptyText="Sin exceso detectado ✓"
          tone="text-warning" rows={above110} adjustLabel="Desc." adjust={d=>d.safeDisc===d.maxDisc?`-${d.safeDisc}`:`-${d.safeDisc} a -${d.maxDisc}`}/>
      </div>
      {suggestions?.shifts.length>0&&<ShiftSuggestions shifts={suggestions.shifts} selectedDay={selectedDay}/>}
    </>
  );
}
