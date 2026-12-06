// Lectura y exportación de Excel con SheetJS
import * as XLSX from "xlsx";

export const readWorkbook = async (file,opts) => XLSX.read(await file.arrayBuffer(),opts);

// Filas de una hoja como arrays (fila 1 = encabezados)
export const sheetRows = (wb,sheetName,opts={}) => XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,...opts});

// Descarga las filas (objetos) como .xlsx, con el ancho de columna ajustado al contenido
export const exportToExcel = (rows,filename) => {
  const ws=XLSX.utils.json_to_sheet(rows);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,"Breaks");
  ws["!cols"]=Object.keys(rows[0]||{}).map(k=>({
    wch:Math.max(k.length,...rows.map(r=>String(r[k]||"").length))+2
  }));
  XLSX.writeFile(wb,filename);
};
