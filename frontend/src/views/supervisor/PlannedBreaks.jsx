import { useState, useEffect, useCallback } from "react";
import { plannedAPI } from "../../api";
import { C, card, btn, tH } from "../../theme";
import { breakEndOf } from "../../lib/time";
import { exportToExcel } from "../../lib/excel";
import { useSort } from "../../hooks/useSort";

const cell = {padding:"8px 10px",fontSize:12};

// Fila con el inicio del break editable; "Guardar" aparece si cambió
function PlannedBreakRow({b,i,onAdjust}) {
  const [editBreak,setEditBreak]=useState(b.break_start?.slice(0,5)||"");
  return (
    <tr style={{background:b.reassigned?C.warningLight:i%2===0?C.bgSecondary:"transparent"}}>
      <td style={{...cell,fontWeight:500}}>{b.name}</td>
      <td style={{...cell,color:C.textSec}}>{b.dni}</td>
      <td style={cell}>{b.start_time?.slice(0,5)}</td>
      <td style={cell}>{b.end_time?.slice(0,5)}</td>
      <td style={{padding:"8px 10px"}}>
        <input type="time" value={editBreak} onChange={e=>setEditBreak(e.target.value)}
          style={{border:`1px solid ${C.border}`,borderRadius:4,padding:"2px 6px",fontSize:12,width:90}}/>
      </td>
      <td style={{...cell,color:C.textSec}}>{editBreak?breakEndOf(editBreak,b.lunch_mins):"—"}</td>
      <td style={cell}>{b.lunch_mins} min</td>
      <td style={{padding:"8px 10px"}}>
        {editBreak!==b.break_start?.slice(0,5)&&(
          <button onClick={()=>onAdjust(b.id,editBreak,b.lunch_mins)}
            style={{padding:"3px 8px",borderRadius:4,border:"none",cursor:"pointer",fontSize:11,background:"#3b82f6",color:"#fff"}}>
            Guardar
          </button>
        )}
      </td>
    </tr>
  );
}

const exportRows = breaks => breaks.map(b=>({
  "Asesor":         b.name,
  "Legajo":         b.dni,
  "Entrada":        b.start_time?.slice(0,5),
  "Salida":         b.end_time?.slice(0,5),
  "Almuerzo (min)": b.lunch_mins,
  "Break inicio":   b.break_start?.slice(0,5),
  "Break fin":      b.break_end?.slice(0,5),
  "Ajustado":       b.reassigned?"Sí":"No",
}));

// Breaks planificados para una fecha: generar, ajustar a mano y exportar
export default function PlannedBreaks({date,onDateChange,showToast}) {
  const [breaks,setBreaks]=useState([]);
  const [loading,setLoading]=useState(false);
  const [generating,setGenerating]=useState(false);
  const {sorted,thProps,icon}=useSort(breaks,"break_start");

  const load=useCallback(async ()=>{
    setLoading(true);
    try {
      const {breaks}=await plannedAPI.list(date);
      setBreaks(breaks||[]);
    } catch(err) {
      console.error("Error al cargar breaks planificados:",err);
      setBreaks([]);
    } finally { setLoading(false); }
  },[date]);

  useEffect(()=>{ load(); },[load]);

  const generate=async ()=>{
    setGenerating(true);
    try {
      const data=await plannedAPI.generate(date);
      showToast(`✅ ${data.total} breaks planificados para ${data.dayName}`);
      await load();
    } catch(err) {
      showToast(err?.error||"Error al generar breaks","error");
    } finally { setGenerating(false); }
  };

  const adjust=async (breakId,breakStart,lunchMins)=>{
    try {
      await plannedAPI.adjust(breakId,breakStart,lunchMins);
      showToast("Break ajustado");
      await load();
    } catch(err) {
      showToast(err?.error||"Error al ajustar break","error");
    }
  };

  const adjustedCount=sorted.filter(b=>b.reassigned).length;
  return (
    <div>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"1rem",flexWrap:"wrap",gap:8}}>
        <div>
          <div style={{fontSize:15,fontWeight:600,color:C.gray900,marginBottom:4}}>Breaks planificados</div>
          <div style={{fontSize:12,color:C.textSec}}>Calculados en base a las jornadas programadas y el requerido de Claro.</div>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          {sorted.length>0&&(
            <button onClick={()=>exportToExcel(exportRows(sorted),`breaks_planificados_${date}.xlsx`)} style={{...btn("yellow"),fontSize:12}}>
              📥 Exportar Excel
            </button>
          )}
          <input type="date" value={date} onChange={e=>onDateChange(e.target.value)}
            style={{padding:"6px 10px",borderRadius:6,border:`1px solid ${C.border}`,fontSize:13}}/>
          <button onClick={generate} disabled={generating}
            style={{...btn(),background:C.yellow,color:C.gray900,fontWeight:600,opacity:generating?0.6:1}}>
            {generating?"Generando...":"⚡ Generar / Regenerar"}
          </button>
        </div>
      </div>
      {loading?(
        <div style={{textAlign:"center",padding:"3rem",color:C.textTer}}>Cargando...</div>
      ):sorted.length===0?(
        <div style={{...card,textAlign:"center",padding:"3rem",color:C.textTer}}>
          <div style={{fontSize:32,marginBottom:8}}>📅</div>
          <div style={{fontWeight:600,marginBottom:4}}>Sin breaks planificados</div>
          <div style={{fontSize:13}}>Hacé click en "Generar" para calcular los breaks del día seleccionado.</div>
        </div>
      ):(
        <div style={card}>
          <div style={{fontSize:13,color:C.textSec,marginBottom:"0.75rem"}}>
            {sorted.length} breaks para {new Date(date+"T12:00:00").toLocaleDateString("es-AR",{weekday:"long",day:"numeric",month:"long"})}
            {adjustedCount>0&&<span style={{marginLeft:8,color:C.warning}}>⚠ {adjustedCount} ajustados manualmente</span>}
          </div>
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse",minWidth:600}}>
              <thead><tr style={{background:C.bgSecondary}}>
                <th {...thProps("name",tH)}>Asesor{icon("name")}</th>
                <th {...thProps("dni",tH)}>Legajo{icon("dni")}</th>
                <th {...thProps("start_time",tH)}>Entrada{icon("start_time")}</th>
                <th {...thProps("end_time",tH)}>Salida{icon("end_time")}</th>
                <th {...thProps("break_start",tH)}>Break{icon("break_start")}</th>
                <th style={tH}>Fin break</th>
                <th {...thProps("lunch_mins",tH)}>Almuerzo{icon("lunch_mins")}</th>
                <th style={tH}>Ajustar</th>
              </tr></thead>
              <tbody>{sorted.map((b,i)=><PlannedBreakRow key={b.id} b={b} i={i} onAdjust={adjust}/>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
