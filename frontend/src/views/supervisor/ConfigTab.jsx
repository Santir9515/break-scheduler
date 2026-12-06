import { usersAPI, schedulesAPI } from "../../api";
import { C, card, btn } from "../../theme";
import { readWorkbook, sheetRows } from "../../lib/excel";
import { isNominaSheet, parseNominaRows, parseDaySheets, parseRequiredRows } from "../../importers";

// Resume una lista de errores de importación para mostrar en un aviso
const resumirErrores = errs => errs.slice(0,3).join(" · ")+(errs.length>3?` · y ${errs.length-3} más`:"");
const TEXT_ROWS = {raw:false,defval:""};
const title = {fontSize:14,fontWeight:600,marginBottom:"0.75rem",color:C.gray900};
const help = {fontSize:12,color:C.textSec,marginBottom:12};

// Botón de carga de Excel (input oculto + label)
const UploadButton = ({id,onChange,variant="yellow",children}) => (
  <>
    <input type="file" accept=".xlsx,.xls" onChange={onChange} style={{display:"none"}} id={id}/>
    <label htmlFor={id} style={{...btn(variant),display:"inline-block",cursor:"pointer"}}>{children}</label>
  </>
);

// Lee el Excel de jornadas: nómina (un asesor por fila) o una hoja por día.
// Devuelve { advisors, schedules, message } o { error }.
const readJornadas = async file => {
  const wb=await readWorkbook(file,{type:"array",cellText:true,cellDates:false});
  const sheets=wb.SheetNames.map(name=>({name,rows:sheetRows(wb,name,TEXT_ROWS)}));

  const nomina=sheets.find(s=>isNominaSheet(s.rows));
  if (nomina) {
    const {advisors,schedules,errors}=parseNominaRows(nomina.rows);
    if (errors.length) return {error:`No se cargó la nómina: ${resumirErrores(errors)}`};
    if (!advisors.length) return {error:`La hoja "${nomina.name}" no tiene asesores`};
    const off=schedules.filter(s=>s.isOff).length;
    return {advisors,schedules,message:`Nómina cargada: ${advisors.length} asesores · ${off} francos detectados`};
  }

  const {advisors,schedules,loadedDays}=parseDaySheets(sheets);
  if (!advisors.length) return {error:loadedDays.length
    ?"Las hojas de días no tienen asesores (se espera el nombre en la columna A)"
    :`No se reconoció el formato. Hojas del archivo: ${wb.SheetNames.join(", ")}. Se espera una hoja por día (LUNES…DOMINGO) o una nómina con columnas DOCUMENTO y LUNES…DOMINGO.`};
  const off=schedules.filter(s=>s.isOff).length;
  return {advisors,schedules,message:`${advisors.length} asesores · ${loadedDays.length} días leídos · ${off} francos detectados`};
};

export default function ConfigTab({required,syncData,showToast}) {
  const onRequiredUpload=async e=>{
    const file=e.target.files[0]; if (!file) return;
    try {
      const wb=await readWorkbook(file);
      const {required:result,errors}=parseRequiredRows(sheetRows(wb,wb.SheetNames[0]));
      const dias=Object.keys(result);
      if (errors.length||!dias.length) {
        showToast(errors.length?`No se cargó el requerido: ${resumirErrores(errors)}`
          :`No se encontraron días en la hoja "${wb.SheetNames[0]}". Se espera una columna "Día" y columnas H0000…H2330.`,"error");
      } else {
        try {
          await schedulesAPI.requiredBulk(result);
          showToast(`Requerido Claro guardado (${dias.length} días)`);
        } catch(apiErr) {
          showToast(apiErr?.error||"No se pudo guardar el requerido en el servidor","error");
        }
        syncData(true);
      }
    } catch { showToast("Error al leer el archivo","error"); }
    e.target.value="";
  };

  const onJornadasUpload=async e=>{
    const file=e.target.files[0]; if (!file) return;
    try {
      const r=await readJornadas(file);
      if (r.error) {
        showToast(r.error,"error");
      } else {
        try {
          await usersAPI.bulk(r.advisors);
          if (r.schedules.length) await schedulesAPI.weeklyBulkByDni(r.schedules);
          await syncData(true);
          showToast(r.message);
        } catch(apiErr) {
          showToast(apiErr?.error||"No se pudieron guardar las jornadas en el servidor","error");
        }
      }
    } catch(err) { console.error(err); showToast("Error al leer el archivo: "+err.message,"error"); }
    e.target.value="";
  };

  return (
    <div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        <div style={card}>
          <div style={title}>Requerido Claro</div>
          <div style={help}>Excel con requerido por intervalo (columnas H0000-H2330). El valor × 2 = asesores requeridos.</div>
          <UploadButton id="claro-upload" onChange={onRequiredUpload} variant={required?"":"yellow"}>
            {required?"✓ Requerido cargado — Actualizar":"📂 Cargar Excel Claro"}
          </UploadButton>
          {required&&<div style={{marginTop:8,fontSize:11,color:C.textTer}}>Días: {Object.keys(required).join(", ")}</div>}
        </div>
        <div style={card}>
          <div style={title}>Carga masiva de jornadas</div>
          <div style={help}>
            Acepta dos formatos: <br/>• Nómina: una hoja con un asesor por fila, columnas DOCUMENTO, APELLIDOS, NOMBRES, EQUIPO y LUNES…DOMINGO ("09:00 - 15:00" u "OFF"). El asesor entra con su DOCUMENTO como usuario y contraseña inicial. <br/>• Una hoja por día (LUNES a DOMINGO) con nombre, entrada, salida, legajo, contraseña, email y supervisor. Los asesores que no figuran en un día quedan de franco (OFF).
          </div>
          <UploadButton id="jornadas-upload" onChange={onJornadasUpload}>📂 Cargar jornadas desde Excel</UploadButton>
        </div>
      </div>
      <div style={{...card,marginTop:16}}>
        <div style={title}>Reasignación automática de breaks</div>
        <div style={{fontSize:12,color:C.textSec}}>
          Cuando un asesor hace un <strong>retiro anticipado</strong> (botón "Finalizar" en Sesiones), el sistema recalcula y reasigna automáticamente los breaks de todos los asesores que aún no tomaron su almuerzo. Los asesores con email configurado reciben también una notificación, y los supervisores configurados en Alertas también son notificados.
        </div>
      </div>
    </div>
  );
}
