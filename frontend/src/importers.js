// Lectura de los Excel de carga (nómina/jornadas y requerido).
// Funciones puras: reciben las filas de una hoja (sheet_to_json con header:1) y no tocan la API.

export const DAY_NAMES = ["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];

// Normaliza un texto para compararlo: minúsculas, sin tildes y solo letras
export const normKey = s => String(s ?? "").trim().toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z]/g,"");

const DAY_BY_KEY = {
  lunes:"lunes", martes:"martes", miercoles:"miércoles", jueves:"jueves",
  viernes:"viernes", sabado:"sábado", domingo:"domingo",
  monday:"lunes", tuesday:"martes", wednesday:"miércoles", thursday:"jueves",
  friday:"viernes", saturday:"sábado", sunday:"domingo",
};

// "Miércoles", "MIERCOLES", "wednesday" → "miércoles"; cualquier otra cosa → null
export const resolveDay = name => DAY_BY_KEY[normKey(name)] || null;

const pad2 = n => String(n).padStart(2,"0");
const validHM = (h,m) => h>=0 && h<=23 && m>=0 && m<=59;

// Celda de horario de la nómina: "09:00 - 15:00" → {start,end}; "OFF"/"FRANCO"/vacío → "OFF"; otra cosa → null
export const parseShiftCell = v => {
  const s = String(v ?? "").trim();
  if (!s || /^(off|franco|libre)$/i.test(s)) return "OFF";
  const m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:-|–|a)\s*(\d{1,2}):(\d{2})(?::\d{2})?$/i);
  if (!m) return null;
  const [h1,m1,h2,m2] = m.slice(1).map(Number);
  if (!validHM(h1,m1) || !validHM(h2,m2)) return null;
  return { start:`${pad2(h1)}:${pad2(m1)}`, end:`${pad2(h2)}:${pad2(m2)}` };
};

// ¿La hoja es una nómina (un asesor por fila y los días como columnas)?
export const isNominaSheet = rows => {
  const header = (rows[0] || []).map(normKey);
  return header.includes("documento") && header.some(h => DAY_BY_KEY[h]);
};

// Nómina → asesores y jornada semanal.
// Usuario y contraseña inicial = DOCUMENTO (salvo que haya columna de contraseña).
// Devuelve { advisors, schedules, errors }.
export const parseNominaRows = rows => {
  const header = (rows[0] || []).map(normKey);
  const col = (...names) => header.findIndex(h => names.includes(h));
  const cDoc = col("documento"), cApe = col("apellidos","apellido"), cNom = col("nombres","nombre");
  const cEquipo = col("equipo","supervisor"), cMail = col("email","mail","correo");
  const cPwd = col("contrasena","password","clave");
  const dayCols = header.map((h,i) => [DAY_BY_KEY[h], i]).filter(([d]) => d);

  const advisors = [], schedules = [], errors = [];
  const seen = new Set();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    if (!r.some(v => String(v ?? "").trim())) continue; // fila vacía
    const fila = i + 1;
    const dni = String(r[cDoc] ?? "").trim().replace(/[.\s]/g,"");
    const name = [r[cNom], r[cApe]].map(v => String(v ?? "").trim()).filter(Boolean).join(" ");
    if (!dni) { errors.push(`Fila ${fila}: falta DOCUMENTO`); continue; }
    if (!name) { errors.push(`Fila ${fila}: falta nombre/apellido`); continue; }
    if (seen.has(dni)) { errors.push(`Fila ${fila}: DOCUMENTO repetido (${dni})`); continue; }
    seen.add(dni);
    const password = cPwd >= 0 && String(r[cPwd] ?? "").trim() ? String(r[cPwd]).trim() : dni;
    if (password.length < 6) { errors.push(`Fila ${fila}: la contraseña inicial tiene menos de 6 caracteres`); continue; }
    advisors.push({
      dni, name, password,
      email: cMail >= 0 ? String(r[cMail] ?? "").trim() : "",
      supervisorName: cEquipo >= 0 ? String(r[cEquipo] ?? "").trim() : "",
    });
    for (const [dayName, c] of dayCols) {
      const sh = parseShiftCell(r[c]);
      if (sh === null) { errors.push(`Fila ${fila}, ${dayName}: horario no reconocido "${r[c]}"`); continue; }
      schedules.push(sh === "OFF"
        ? { dni, dayName, isOff:true, startTime:null, endTime:null }
        : { dni, dayName, isOff:false, startTime:sh.start, endTime:sh.end });
    }
  }
  return { advisors, schedules, errors, days: dayCols.map(([d]) => d) };
};

// Requerido por intervalo → { día: { "HH:MM": asesores } }.
// Busca las columnas por encabezado ("Día" y "H0000"…"H2330"); el valor × 2 = asesores requeridos.
// Si no hay encabezados reconocibles, usa el formato viejo: día en la columna B e intervalos desde la C.
export const parseRequiredRows = rows => {
  const header = (rows[0] || []).map(v => String(v ?? "").trim());
  let cDay = header.findIndex(h => ["dia","day"].includes(normKey(h)));
  const ivCols = {};
  header.forEach((h,i) => {
    const m = h.match(/^H(\d{2})(\d{2})$/i);
    if (m && validHM(+m[1],+m[2]) && (m[2]==="00"||m[2]==="30")) ivCols[`${m[1]}:${m[2]}`] = i;
  });
  if (cDay < 0 || !Object.keys(ivCols).length) {
    cDay = 1;
    for (let j = 0; j < 48; j++) ivCols[`${pad2(Math.floor(j/2))}:${j%2?"30":"00"}`] = j + 2;
  }

  const required = {}, errors = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const raw = r[cDay];
    if (!String(raw ?? "").trim()) continue;
    const day = resolveDay(raw);
    if (!day) { errors.push(`Fila ${i + 1}: día no reconocido "${raw}"`); continue; }
    required[day] = {};
    for (const [iv, c] of Object.entries(ivCols)) {
      const n = parseFloat(String(r[c] ?? "").replace(",", "."));
      required[day][iv] = Math.ceil((Number.isFinite(n) ? n : 0) * 2);
    }
  }
  return { required, errors };
};

// Formato "una hoja por día" (LUNES…DOMINGO). En cada hoja, desde la fila 2:
// A nombre · B entrada · C salida · D legajo · E contraseña · F email · G supervisor.
// Un asesor sin horario en una hoja, o que no figura en ella, queda de franco ese día.
// sheets: [{ name, rows }]. Devuelve { advisors, schedules, loadedDays }.
const parseTimeCell = v => {
  if (v===null||v===undefined||v==="") return null;
  const str=String(v).trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
    const parts=str.split(":");
    return `${pad2(parseInt(parts[0]))}:${parts[1]}`;
  }
  const num=parseFloat(str);
  if (!isNaN(num)&&num>=0&&num<1) { const m=Math.round(num*1440)%1440; return `${pad2(Math.floor(m/60))}:${pad2(m%60)}`; } // fracción de día de Excel
  if (!isNaN(num)&&num>=0&&num<24) return `${pad2(Math.floor(num))}:00`;
  return null;
};

export const parseDaySheets = sheets => {
  const advByDni={}, weeklyByDni={};
  const loadedDays=sheets.map(s=>resolveDay(s.name)).filter(Boolean);

  for (const {name:sheetName,rows} of sheets) {
    const dayKey=resolveDay(sheetName);
    if (!dayKey) continue; // hojas que no son días (LEEME, etc.)
    for (let i=1;i<rows.length;i++) {
      const row=rows[i]; if (!row||!row[0]) continue;
      const name=String(row[0]).trim(); if (!name) continue;
      const s=parseTimeCell(row[1]), en=parseTimeCell(row[2]);
      const dni=String(row[3]||`auto_${Date.now()}_${i}`).trim();
      const email=String(row[5]||"").trim();
      const supervisor=String(row[6]||"").trim();
      if (!advByDni[dni]) {
        // contraseña vacía: el servidor usa DEFAULT_ADVISOR_PASSWORD
        advByDni[dni]={dni,name,password:String(row[4]||"").trim(),email,supervisorName:supervisor};
      } else {
        if (email) advByDni[dni].email=email;
        if (supervisor) advByDni[dni].supervisorName=supervisor;
      }
      (weeklyByDni[dni] ||= {})[dayKey]=s&&en?{start:s,end:en}:"OFF";
    }
  }

  // Días cargados en los que el asesor no figura → franco
  for (const dni of Object.keys(advByDni))
    for (const day of loadedDays) if (!(day in weeklyByDni[dni])) weeklyByDni[dni][day]="OFF";

  const schedules=[];
  for (const [dni,days] of Object.entries(weeklyByDni))
    for (const [dayName,sch] of Object.entries(days))
      schedules.push(sch==="OFF"
        ? {dni,dayName,isOff:true,startTime:null,endTime:null}
        : {dni,dayName,isOff:false,startTime:sch.start,endTime:sch.end});

  return {advisors:Object.values(advByDni),schedules,loadedDays};
};
