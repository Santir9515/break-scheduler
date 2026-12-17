// Utilidades de horarios: "HH:MM" ↔ minutos, días y almuerzo

export const DAYS_ES = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"]; // índice = Date.getDay()
export const WEEK_DAYS = ["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];
export const INTERVALS = Array.from({length:48},(_,i)=>`${String(Math.floor(i/2)).padStart(2,"0")}:${i%2===0?"00":"30"}`);

export const t2m = t => { if(!t) return 0; const [h,m]=String(t).split(":").map(Number); return h*60+(m||0); };
export const m2t = m => `${String(Math.floor(((m%1440)+1440)%1440/60)).padStart(2,"0")}:${String(((m%1440)+1440)%1440%60).padStart(2,"0")}`;

// Minutos trabajados; si la salida es anterior a la entrada, el turno cruza la medianoche
export const workedMins = (s,e) => { let sm=t2m(s),em=t2m(e); if(em<=sm) em+=1440; return em-sm; };
// Almuerzo: 5 minutos por hora trabajada
export const lunchFor = (s,e) => Math.floor(workedMins(s,e)/60)*5;
export const breakEndOf = (breakStart,lunchMins) => m2t(t2m(breakStart)+lunchMins);

export const todayES = () => DAYS_ES[new Date().getDay()];
export const nowMins = () => new Date().getHours()*60+new Date().getMinutes();
export const capitalize = s => s.charAt(0).toUpperCase()+s.slice(1);

// Hora local "HH:MM" de una fecha
export const fmtClock = d => new Date(d).toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"});

// Hora si es de hoy; si no, "dd/mm HH:MM" (los avisos guardados pueden ser de otros días)
export const fmtWhen = (d, now = new Date()) => {
  const x=new Date(d);
  if (x.toDateString()===now.toDateString()) return fmtClock(x);
  return `${String(x.getDate()).padStart(2,"0")}/${String(x.getMonth()+1).padStart(2,"0")} ${fmtClock(x)}`;
};

// "YYYY-MM-DD" de una fecha en hora local (toISOString usaría UTC y correría el día después de las 21:00)
export const localISODate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;

// Mañana en hora local (por defecto de la planificación)
export const tomorrowISO = () => { const d=new Date(); d.setDate(d.getDate()+1); return localISODate(d); };
