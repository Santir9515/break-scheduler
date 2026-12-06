// Datos y archivos de prueba (inventados)
import * as XLSX from "xlsx";
import { INTERVALS } from "../lib/time";

// Arma un .xlsx en memoria: sheets = { "Hoja1": [[encabezados], [fila], ...] }
export const xlsxFile = (sheets,name="prueba.xlsx") => {
  const wb=XLSX.utils.book_new();
  for (const [sheetName,rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),sheetName);
  const buf=XLSX.write(wb,{type:"array",bookType:"xlsx"});
  return new File([buf],name,{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
};

export const advisor = (i,extra={}) => ({id:`u${i}`,dni:`3000000${i}`,name:`Asesor ${i}`,role:"advisor",email:"",supervisor:"Sup A",...extra});

// Jornada semanal igual todos los días hábiles, sábado y domingo de franco
export const weekOf = (start,end) => ({
  lunes:{start,end},martes:{start,end},"miércoles":{start,end},jueves:{start,end},viernes:{start,end},
  "sábado":"OFF",domingo:"OFF",
});

// Requerido: n asesores entre desde y hasta (HH:MM, intervalos de 30 min), 0 el resto
export const requiredDay = (n,desde="09:00",hasta="18:00") =>
  Object.fromEntries(INTERVALS.map(iv=>[iv,iv>=desde&&iv<hasta?n:0]));

// Sesión en formato interno (como la deja mapSession)
export const session = (i,extra={}) => ({
  id:`s${i}`,userId:`u${i}`,name:`Asesor ${i}`,dni:`3000000${i}`,email:"",active:true,
  startTime:"09:00",endTime:"18:00",lunchMins:45,breakStart:null,breakEnd:null,breakAssigned:false,
  loginTime:new Date().toISOString(),day:"lunes",...extra,
});

// Sesión como la devuelve la API
export const apiSession = (i,extra={}) => ({
  id:`s${i}`,user_id:`u${i}`,name:`Asesor ${i}`,dni:`3000000${i}`,email:null,
  actual_start:"09:00:00",actual_end:"18:00:00",lunch_mins:45,planned_start:"09:00:00",planned_end:"18:00:00",
  login_time:new Date().toISOString(),active:true,break_start:null,break_end:null,day_date:"2026-12-07",
  supervisor_name:"Sup A",...extra,
});
