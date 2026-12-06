import { useState, useEffect, useCallback } from "react";
import { plannedAPI } from "../../api";
import { card, cardBox, btn, tH } from "../../theme";
import { breakEndOf } from "../../lib/time";
import { exportToExcel } from "../../lib/excel";
import { useSort } from "../../hooks/useSort";

const cell = "py-2 px-2.5 text-[12px]";

// Fila con el inicio del break editable; "Guardar" aparece si cambió
function PlannedBreakRow({b,i,onAdjust}) {
  const [editBreak,setEditBreak]=useState(b.break_start?.slice(0,5)||"");
  return (
    <tr className={b.reassigned?"bg-warning-light":i%2===0?"bg-page":"bg-transparent"}>
      <td className={`${cell} font-medium`}>{b.name}</td>
      <td className={`${cell} text-muted`}>{b.dni}</td>
      <td className={cell}>{b.start_time?.slice(0,5)}</td>
      <td className={cell}>{b.end_time?.slice(0,5)}</td>
      <td className="py-2 px-2.5">
        <input type="time" value={editBreak} onChange={e=>setEditBreak(e.target.value)}
          className="border border-line rounded py-0.5 px-1.5 text-[12px] w-26"/>
      </td>
      <td className={`${cell} text-muted`}>{editBreak?breakEndOf(editBreak,b.lunch_mins):"—"}</td>
      <td className={cell}>{b.lunch_mins} min</td>
      <td className="py-2 px-2.5">
        {editBreak!==b.break_start?.slice(0,5)&&(
          <button onClick={()=>onAdjust(b.id,editBreak,b.lunch_mins)}
            className="py-0.75 px-2 rounded cursor-pointer text-[11px] bg-action text-white">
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
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <div className="text-[15px] font-semibold text-ink mb-1">Breaks planificados</div>
          <div className="text-[12px] text-muted">Calculados en base a las jornadas programadas y el requerido del cliente.</div>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          {sorted.length>0&&(
            <button onClick={()=>exportToExcel(exportRows(sorted),`breaks_planificados_${date}.xlsx`)} className={btn("yellow","s12")}>
              📥 Exportar Excel
            </button>
          )}
          <input type="date" value={date} onChange={e=>onDateChange(e.target.value)}
            className="py-1.5 px-2.5 rounded-md border border-line text-[13px]"/>
          <button onClick={generate} disabled={generating} className={`${btn("accent")} ${generating?"opacity-60":""}`}>
            {generating?"Generando...":"⚡ Generar / Regenerar"}
          </button>
        </div>
      </div>
      {loading?(
        <div className="text-center p-12 text-faint">Cargando...</div>
      ):sorted.length===0?(
        <div className={`${cardBox} text-center p-12 text-faint`}>
          <div className="text-[32px] mb-2">📅</div>
          <div className="font-semibold mb-1">Sin breaks planificados</div>
          <div className="text-[13px]">Hacé click en "Generar" para calcular los breaks del día seleccionado.</div>
        </div>
      ):(
        <div className={card}>
          <div className="text-[13px] text-muted mb-3">
            {sorted.length} breaks para {new Date(date+"T12:00:00").toLocaleDateString("es-AR",{weekday:"long",day:"numeric",month:"long"})}
            {adjustedCount>0&&<span className="ml-2 text-warning">⚠ {adjustedCount} ajustados manualmente</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[600px]">
              <thead><tr className="bg-page">
                <th {...thProps("name",tH)}>Asesor{icon("name")}</th>
                <th {...thProps("dni",tH)}>Legajo{icon("dni")}</th>
                <th {...thProps("start_time",tH)}>Entrada{icon("start_time")}</th>
                <th {...thProps("end_time",tH)}>Salida{icon("end_time")}</th>
                <th {...thProps("break_start",tH)}>Break{icon("break_start")}</th>
                <th className={tH}>Fin break</th>
                <th {...thProps("lunch_mins",tH)}>Almuerzo{icon("lunch_mins")}</th>
                <th className={tH}>Ajustar</th>
              </tr></thead>
              <tbody>{sorted.map((b,i)=><PlannedBreakRow key={b.id} b={b} i={i} onAdjust={adjust}/>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
