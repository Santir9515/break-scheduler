import { card, btn, tH, tdBase, badge } from "../../theme";
import { todayES } from "../../lib/time";
import { readWorkbook, sheetRows } from "../../lib/excel";
import { analyzeCmsRows, hhmm } from "../../lib/cms";

const SEVERITY_BADGE = {danger:"danger",warning:"warning",info:"info"};
const fmtMins = m => `${Math.floor(m/60)}h${String(m%60).padStart(2,"0")}m`;
const cellCls = `${tdBase} text-[12px] text-ink`;

// Carga del reporte de logueos de Avaya CMS y su análisis contra las jornadas
export default function CmsTab({cmsData,setCmsData,advisors,weekly,showToast}) {
  const onUpload=async e=>{
    const file=e.target.files[0]; if (!file) return;
    try {
      const wb=await readWorkbook(file);
      const result=analyzeCmsRows(sheetRows(wb,wb.SheetNames[0]),advisors,weekly,todayES());
      if (!result.total) {
        showToast("No se encontraron logueos en el archivo. Revisá que tenga las columnas Agent, Login Time y Logout Time.","error");
      } else {
        setCmsData(result);
        showToast(`Análisis cargado: ${result.total} agentes, ${result.alerts.length} con alertas`);
      }
    } catch(err) { console.error(err); showToast("Error al leer el archivo","error"); }
    e.target.value="";
  };

  return (
    <div>
      <div className="mb-4">
        <div className="text-[15px] font-semibold text-ink">Análisis CMS Avaya</div>
        <div className="text-[12px] text-muted mt-0.75">Cargá el reporte de logueos del CMS para analizar cumplimiento real.</div>
      </div>
      <div className={`${card} mb-4`}>
        <div className="text-[13px] font-semibold mb-2 text-ink">Cargar reporte CMS</div>
        <div className="text-[12px] text-muted mb-3">
          Excel exportado desde Avaya CMS Supervisor, con una fila por logueo. Las columnas se reconocen por su encabezado:
          agente (Agent / Agent Name / Login ID: legajo, DNI o nombre como figura en la app), Login Time, Logout Time y, opcional, Date.
          Si no hay encabezados reconocibles se usan las columnas A (agente), D (login), F (logout) y G (fecha).
        </div>
        <input type="file" accept=".xlsx,.xls" onChange={onUpload} className="hidden" id="logueo-upload"/>
        <label htmlFor="logueo-upload" className={`${btn("yellow")} inline-block`}>
          📂 Cargar Excel CMS
        </label>
      </div>
      {cmsData&&(
        <div className={card}>
          <div className="text-[13px] font-semibold mb-3 text-ink">
            Resultados — {cmsData.total} agentes analizados · {cmsData.alerts.length} con alertas · fecha {cmsData.date}
          </div>
          {!cmsData.byHeader&&(
            <div className="text-[12px] text-warning mb-3">
              ⚠ No se reconocieron los encabezados; se leyeron las columnas A, D y F.
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse min-w-[760px]">
              <thead><tr>{["Agente","Jornada plan.","Logueos","Primer login","Último logout","Trabajado","Alertas"].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
              <tbody>{cmsData.summary.map(r=>(
                <tr key={r.agentId}>
                  <td className={`${cellCls} font-semibold`}>
                    {r.name}
                    {r.name!==r.agentId&&<div className="text-[11px] text-faint font-normal">{r.agentId}</div>}
                  </td>
                  <td className={`${tdBase} text-[12px] text-muted`}>{r.plannedStart!=null?`${hhmm(r.plannedStart)}–${hhmm(r.plannedEnd%1440)}`:"—"}</td>
                  <td className={cellCls}>{r.sessions.length}</td>
                  <td className={cellCls}>{hhmm(r.firstLogin)}</td>
                  <td className={cellCls}>{hhmm(r.lastLogout)}</td>
                  <td className={cellCls}>{fmtMins(r.totalWorked)}</td>
                  <td className={cellCls}>
                    {r.alerts.length===0
                      ?<span className={badge("success")}>Sin alertas</span>
                      :<div className="flex flex-col gap-1 items-start">
                        {r.alerts.map((a,i)=><span key={i} className={badge(SEVERITY_BADGE[a.severity])}>{a.msg}</span>)}
                      </div>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
