import { C, card, tH, tD, badgeStyle } from "../../theme";

// Tabla de intervalos (déficit o exceso) con la columna de ajuste en el color indicado
function IntervalTable({title,emptyText,color,rows,adjustLabel,adjust}) {
  return (
    <div style={card}>
      <div style={{fontSize:13,fontWeight:600,color,marginBottom:"0.75rem"}}>{title}</div>
      {rows.length===0
        ?<div style={{fontSize:13,color:C.textTer}}>{emptyText}</div>
        :(
        <div style={{maxHeight:220,overflowY:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr>{["Intervalo","Activos","Req.",adjustLabel,"%"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(d=>(
              <tr key={d.interval}>
                <td style={{...tD,fontWeight:600}}>{d.interval}</td>
                <td style={{...tD,fontSize:12}}>{d.active}</td>
                <td style={{...tD,fontSize:12}}>{d.required}</td>
                <td style={{...tD,fontSize:12,color,fontWeight:600}}>{adjust(d)}</td>
                <td style={{...tD,fontSize:12,color}}>{d.compliance}%</td>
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
    <div style={{...card,marginTop:16,borderLeft:`4px solid ${C.info}`}}>
      <div style={{fontSize:13,fontWeight:600,color:C.info,marginBottom:4}}>
        💡 Sugerencias de cambio de jornada para {selectedDay}
      </div>
      <div style={{fontSize:12,color:C.textSec,marginBottom:"0.75rem"}}>
        Estos asesores pueden desplazar su horario (misma cantidad de horas) para mejorar la cobertura en los intervalos en riesgo.
      </div>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",minWidth:500}}>
          <thead><tr>{["Asesor","Horario actual","Horario sugerido","Ajuste","Almuerzo"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
          <tbody>
            {shifts.map((s,i)=>{
              const earlier=s.shift.startsWith("-");
              return (
                <tr key={i} style={{background:i%2===0?C.bgSecondary:"transparent"}}>
                  <td style={{...tD,fontWeight:600,fontSize:12}}>{s.advisor}</td>
                  <td style={{...tD,fontSize:12,color:C.textSec}}>{s.current}</td>
                  <td style={{...tD,fontSize:12,fontWeight:600,color:C.info}}>{s.proposed}</td>
                  <td style={{...tD,fontSize:12}}>
                    <span style={badgeStyle(earlier?"warning":"info")}>
                      {earlier?`Adelantar ${s.shift.replace("-","")} hs`:`Retrasar ${s.shift.replace("+","")} hs`}
                    </span>
                  </td>
                  <td style={{...tD,fontSize:12}}>{s.lunchMins} min</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{fontSize:11,color:C.textTer,marginTop:8}}>
        * Sugerencias automáticas basadas en cobertura. Confirmar con el asesor antes de aplicar.
      </div>
    </div>
  );
}

export default function CoverageTables({below100,above110,isViewingToday,suggestions,selectedDay}) {
  return (
    <>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <IntervalTable title={isViewingToday?"Cupos extra sugeridos":"Intervalos con déficit"} emptyText="Sin intervalos en riesgo ✓"
          color={C.danger} rows={below100} adjustLabel="Extras" adjust={d=>`+${d.required-d.active}`}/>
        <IntervalTable title={isViewingToday?"Desconexiones sugeridas":"Intervalos con exceso"} emptyText="Sin exceso detectado ✓"
          color={C.warning} rows={above110} adjustLabel="Desc." adjust={d=>`-${d.safeDisc}`}/>
      </div>
      {suggestions?.shifts.length>0&&<ShiftSuggestions shifts={suggestions.shifts} selectedDay={selectedDay}/>}
    </>
  );
}
