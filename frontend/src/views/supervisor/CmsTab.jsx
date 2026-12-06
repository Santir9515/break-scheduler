import { C, card, btn, tH, tD } from "../../theme";
import { todayES } from "../../lib/time";
import { readWorkbook, sheetRows } from "../../lib/excel";
import { analyzeCmsRows } from "../../lib/cms";

// Carga del reporte de logueos de Avaya CMS y su análisis contra las jornadas
export default function CmsTab({cmsData,setCmsData,advisors,weekly,showToast}) {
  const onUpload=async e=>{
    const file=e.target.files[0]; if (!file) return;
    try {
      const wb=await readWorkbook(file);
      const result=analyzeCmsRows(sheetRows(wb,wb.SheetNames[0]),advisors,weekly,todayES());
      setCmsData(result);
      showToast(`Análisis cargado: ${result.total} agentes, ${result.alerts.length} con alertas`);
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
          Excel con columnas: Agent Name · Login Time · Logout Time · Logout Reason (exportado desde Avaya CMS Supervisor)
        </div>
        <input type="file" accept=".xlsx,.xls" onChange={onUpload} style={{display:"none"}} id="logueo-upload"/>
        <label htmlFor="logueo-upload" style={{...btn("yellow"),display:"inline-block",cursor:"pointer"}}>
          📂 Cargar Excel CMS
        </label>
      </div>
      {cmsData&&(
        <div style={card}>
          <div style={{fontSize:13,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>
            Resultados — {Object.keys(cmsData).length} agentes analizados
          </div>
          <div style={{overflowX:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse",minWidth:500}}>
              <thead><tr>{["Agente","Logueos","Login más temprano","Logout más tarde"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
              <tbody>{Object.entries(cmsData).map(([name,data])=>(
                <tr key={name}>
                  <td style={{...tD,fontWeight:600,fontSize:12}}>{name}</td>
                  <td style={{...tD,fontSize:12}}>{data.logins}</td>
                  <td style={{...tD,fontSize:12}}>{data.firstLogin||"—"}</td>
                  <td style={{...tD,fontSize:12}}>{data.lastLogout||"—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
