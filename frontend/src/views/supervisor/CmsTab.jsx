import { C, card, btn, tH, tD, badgeStyle } from "../../theme";
import { todayES } from "../../lib/time";
import { readWorkbook, sheetRows } from "../../lib/excel";
import { analyzeCmsRows, hhmm } from "../../lib/cms";

const SEVERITY_BADGE = {danger:"danger",warning:"warning",info:"info"};
const fmtMins = m => `${Math.floor(m/60)}h${String(m%60).padStart(2,"0")}m`;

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
      <div style={{marginBottom:"1rem"}}>
        <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Análisis CMS Avaya</div>
        <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Cargá el reporte de logueos del CMS para analizar cumplimiento real.</div>
      </div>
      <div style={{...card,marginBottom:"1rem"}}>
        <div style={{fontSize:13,fontWeight:600,marginBottom:8,color:C.gray900}}>Cargar reporte CMS</div>
        <div style={{fontSize:12,color:C.textSec,marginBottom:12}}>
          Excel exportado desde Avaya CMS Supervisor, con una fila por logueo. Las columnas se reconocen por su encabezado:
          agente (Agent / Agent Name / Login ID: legajo, DNI o nombre como figura en la app), Login Time, Logout Time y, opcional, Date.
          Si no hay encabezados reconocibles se usan las columnas A (agente), D (login), F (logout) y G (fecha).
        </div>
        <input type="file" accept=".xlsx,.xls" onChange={onUpload} style={{display:"none"}} id="logueo-upload"/>
        <label htmlFor="logueo-upload" style={{...btn("yellow"),display:"inline-block",cursor:"pointer"}}>
          📂 Cargar Excel CMS
        </label>
      </div>
      {cmsData&&(
        <div style={card}>
          <div style={{fontSize:13,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>
            Resultados — {cmsData.total} agentes analizados · {cmsData.alerts.length} con alertas · fecha {cmsData.date}
          </div>
          {!cmsData.byHeader&&(
            <div style={{fontSize:12,color:C.warning,marginBottom:"0.75rem"}}>
              ⚠ No se reconocieron los encabezados; se leyeron las columnas A, D y F.
            </div>
          )}
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse",minWidth:760}}>
              <thead><tr>{["Agente","Jornada plan.","Logueos","Primer login","Último logout","Trabajado","Alertas"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
              <tbody>{cmsData.summary.map(r=>(
                <tr key={r.agentId}>
                  <td style={{...tD,fontWeight:600,fontSize:12}}>
                    {r.name}
                    {r.name!==r.agentId&&<div style={{fontSize:11,color:C.textTer,fontWeight:400}}>{r.agentId}</div>}
                  </td>
                  <td style={{...tD,fontSize:12,color:C.textSec}}>{r.plannedStart!=null?`${hhmm(r.plannedStart)}–${hhmm(r.plannedEnd%1440)}`:"—"}</td>
                  <td style={{...tD,fontSize:12}}>{r.sessions.length}</td>
                  <td style={{...tD,fontSize:12}}>{hhmm(r.firstLogin)}</td>
                  <td style={{...tD,fontSize:12}}>{hhmm(r.lastLogout)}</td>
                  <td style={{...tD,fontSize:12}}>{fmtMins(r.totalWorked)}</td>
                  <td style={{...tD,fontSize:12}}>
                    {r.alerts.length===0
                      ?<span style={badgeStyle("success")}>Sin alertas</span>
                      :<div style={{display:"flex",flexDirection:"column",gap:4,alignItems:"flex-start"}}>
                        {r.alerts.map((a,i)=><span key={i} style={badgeStyle(SEVERITY_BADGE[a.severity])}>{a.msg}</span>)}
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
