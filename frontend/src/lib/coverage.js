// Cálculos de cobertura por intervalo de 30 min: cumplimiento, déficit/exceso y sugerencias
import { INTERVALS, t2m, m2t } from "./time";

// Inicio y fin en minutos de un turno; si cruza la medianoche, el fin pasa de 1440
const shiftRange = (start,end) => { const sm=t2m(start); let em=t2m(end); if (em<=sm) em+=1440; return [sm,em]; };
const pct = (n,req) => req>0?Math.round(n/req*1000)/10:null;

// Índices de intervalo que ocupa un break que empieza en startM y dura durM minutos
export const coveredIdxs = (startM,durM) => {
  const r=[];
  for (let i=Math.floor(startM/30); i<Math.ceil((startM+durM)/30); i++) if(i>=0&&i<48) r.push(i);
  return r;
};

// Asesores trabajando (fuera de su break) en cada intervalo, sin contar a excludeId
export const buildActiveMap = (sessions,excludeId) => {
  const a=new Array(48).fill(0);
  for (const s of sessions) {
    if (!s.active||s.userId===excludeId) continue;
    const [sm,em]=shiftRange(s.startTime,s.endTime);
    const bsm=s.breakStart?t2m(s.breakStart):null;
    const bem=bsm!=null?bsm+s.lunchMins:null;
    for (let i=0; i<48; i++) {
      const is=i*30;
      if (sm<=is&&is<em) { if (bsm!=null&&bsm<=is&&is<bem) continue; a[i]++; }
    }
  }
  return a;
};

// ¿El break de la sesión deja algún intervalo por debajo del requerido?
export const breakImpacts = (session,activeSessions,reqDay) => {
  if (!session.breakStart) return false;
  const oa=buildActiveMap(activeSessions,session.userId);
  for (const i of coveredIdxs(t2m(session.breakStart),session.lunchMins)) {
    const req=reqDay[INTERVALS[i]]||0;
    if (req>0&&oa[i]<req) return true;
  }
  return false;
};

// Cobertura del día por intervalo.
// Hoy: "real" son los logueados fuera de break; para otros días se usa lo planificado en las jornadas.
export const computeCoverage = ({activeSessions,advisors,weekly,selectedDay,reqForDay,isViewingToday}) =>
  INTERVALS.map((interval,idx)=>{
    const req=reqForDay[interval]||0;
    const is=idx*30;

    let real=0;
    for (const s of activeSessions) {
      const [sm,em]=shiftRange(s.startTime,s.endTime);
      if (sm<=is&&is<em) {
        if (s.breakStart) { const bsm=t2m(s.breakStart),bem=bsm+s.lunchMins; if (bsm<=is&&is<bem) continue; }
        real++;
      }
    }

    let planned=0;
    advisors.forEach(u=>{
      const ds=(weekly[String(u.dni)]||{})[selectedDay];
      if (!ds||ds==="OFF") return;
      const [sm,em]=shiftRange(ds.start,ds.end);
      if (sm<=is&&is<em) planned++;
    });

    const compReal=pct(real,req), compPlan=pct(planned,req);
    return {
      interval,required:req,real,planned,compReal,compPlan,
      active:isViewingToday?real:planned,
      compliance:isViewingToday?compReal:compPlan,
    };
  });

// Intervalos por debajo del 100%
export const deficitIntervals = rows => rows.filter(d=>d.compliance!=null&&d.compliance<100&&d.required>0);

// Intervalos sobre el 110%: Claro paga hasta 110%, lo que sobra penaliza.
// Se pueden desconectar los que excedan ceil(requerido × 1.1), sin bajar nunca del 100%.
export const excessIntervals = rows => rows
  .filter(d=>d.compliance!=null&&d.compliance>110&&d.required>0)
  .map(d=>{
    const maxAllowed=Math.ceil(d.required*1.1);
    return {...d,safeDisc:Math.max(0,d.active-maxAllowed),maxAllowed};
  })
  .filter(d=>d.safeDisc>0);

// Cumplimiento promedio; hoy solo cuenta los intervalos que ya empezaron
export const averageCompliance = (rows,isViewingToday,nowM) => {
  const v=rows.filter(d=>{
    if (d.compliance==null||d.required<=0) return false;
    return isViewingToday?t2m(d.interval)<=nowM:true;
  });
  return v.length?Math.round(v.reduce((s,d)=>s+d.compliance,0)/v.length*10)/10:null;
};

// Sugerencias para días futuros: asesores que, corriendo su horario ±30 a 120 min
// (misma duración), cubrirían un intervalo en déficit que hoy no cubren. Máximo 10.
export const shiftSuggestions = ({rows,advisors,weekly,selectedDay}) => {
  const under=rows.map((d,i)=>({...d,idx:i})).filter(d=>d.compliance!=null&&d.compliance<100&&d.required>0);
  if (!under.length) return null;
  const underIntervals=under.map(d=>d.idx);

  const suggestions=[];
  advisors.forEach(u=>{
    const ds=(weekly[String(u.dni)]||{})[selectedDay];
    if (!ds||ds==="OFF") return;
    const [sm,em]=shiftRange(ds.start,ds.end);
    const dur=em-sm;
    for (const shift of [-120,-90,-60,-30,30,60,90,120]) {
      const newSm=(sm+shift+1440)%1440;
      const coversNew=underIntervals.some(ui=>{
        const is=ui*30;
        const curCovers=sm<=is&&is<em||(em<sm&&(is>=sm||is<em));
        const newCovers=newSm<=is&&is<(newSm+dur)||(newSm+dur>1440&&(is>=newSm||is<(newSm+dur)%1440));
        return !curCovers&&newCovers;
      });
      if (coversNew) {
        suggestions.push({
          type:"shift", advisor:u.name, dni:u.dni,
          current:`${ds.start}–${ds.end}`,
          proposed:`${m2t(newSm)}–${m2t((newSm+dur)%1440)}`,
          shift:shift>0?`+${shift/60}h`:`${shift/60}h`,
          lunchMins:Math.floor(dur/60)*5,
        });
        break; // una sugerencia por asesor
      }
    }
  });

  const seen=new Set();
  const shifts=suggestions.filter(s=>{
    const key=`${s.dni}-${s.proposed}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0,10);
  return {under,shifts};
};
