// Análisis del reporte de logueos de Avaya CMS contra las jornadas planificadas

export const hhmm = m => `${Math.floor(m/60).toString().padStart(2,"0")}:${(m%60).toString().padStart(2,"0")}`;

// Hora → minutos. Acepta "H:MM", "HH:MM:SS", "2026-12-05 09:10:00" y horas de Excel
// (número: la parte decimal es la fracción del día, ej. 0.375 = 09:00).
const parseT = t => {
  if (t===null||t===undefined||t==="") return null;
  if (typeof t==="number") return Math.round((t%1)*1440)%1440;
  const m=String(t).match(/(\d{1,2}):(\d{2})/);
  return m?parseInt(m[1])*60+parseInt(m[2]):null;
};

// Fecha del reporte: si Excel la guardó como número de serie, se pasa a dd/mm/aaaa
const fmtDate = v => {
  if (typeof v!=="number"||v<1) return v;
  const d=new Date(Math.round((v-25569)*864e5)); // 25569 = días entre 1899-12-30 y 1970-01-01
  return `${String(d.getUTCDate()).padStart(2,"0")}/${String(d.getUTCMonth()+1).padStart(2,"0")}/${d.getUTCFullYear()}`;
};

const norm = s => String(s??"").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ");

// Columnas del reporte según los encabezados; si no se reconocen, A agente · D login · F logout · G fecha
export const detectCmsColumns = header => {
  const h=(header||[]).map(norm);
  const find=(...tests)=>h.findIndex(x=>tests.some(t=>t(x)));
  const login=find(x=>x==="login time",x=>x==="login",x=>x.startsWith("login time"),x=>x==="hora de login");
  const logout=find(x=>x==="logout time",x=>x==="logout",x=>x.startsWith("logout time"),x=>x==="hora de logout");
  const agent=find(x=>x==="agent name",x=>x==="agent",x=>x==="agente",x=>x==="login id",x=>x.startsWith("agent"));
  const date=find(x=>x==="date",x=>x==="fecha");
  if (login<0||logout<0||agent<0) return {agent:0,login:3,logout:5,date:6,byHeader:false};
  return {agent,login,logout,date,byHeader:true};
};

// rows: filas de la hoja (fila 1 = encabezados). El agente se busca por legajo, id o nombre.
// Devuelve { summary, alerts, total, date, byHeader }.
export const analyzeCmsRows = (rows,advisors,weekly,dayName) => {
  const col=detectCmsColumns(rows[0]);
  const advisorMap={};
  advisors.forEach(u=>{ advisorMap[String(u.dni)]=u; advisorMap[String(u.id)]=u; advisorMap[norm(u.name)]=u; });

  // Sesiones agrupadas por agente
  const byAgent={};
  for (let i=1;i<rows.length;i++){
    const row=rows[i]; if (!row||!row[col.agent]) continue;
    const agentId=String(row[col.agent]).trim();
    const loginM=parseT(row[col.login]);
    const logoutM=parseT(row[col.logout]);
    if (loginM===null||logoutM===null) continue;
    let dur=logoutM-loginM;
    if (dur<0) dur+=1440;
    if (!byAgent[agentId]) byAgent[agentId]={sessions:[],user:advisorMap[agentId]||advisorMap[norm(agentId)]||null};
    byAgent[agentId].sessions.push({loginM,logoutM,durMins:dur});
  }

  const alerts=[], summary=[];
  const TOLERANCE=0; // minutos

  Object.entries(byAgent).forEach(([agentId,data])=>{
    let {sessions,user}=data;
    if (!sessions.length) return;
    sessions.sort((a,b)=>a.loginM-b.loginM);
    const firstLogin=sessions[0].loginM;
    const lastLogout=sessions[sessions.length-1].logoutM;
    const totalWorked=sessions.reduce((s,x)=>s+x.durMins,0);
    const multiSessions=sessions.length>1;

    // Jornada planificada del día según la app
    let plannedStart=null,plannedEnd=null,plannedMins=null;
    if (user) {
      const ds=(weekly[String(user.dni)]||{})[dayName];
      if (ds&&ds!=="OFF") {
        plannedStart=parseT(ds.start);
        plannedEnd=parseT(ds.end);
        if (plannedEnd<=plannedStart) plannedEnd+=1440;
        plannedMins=plannedEnd-plannedStart;
        user={...user,startTime:ds.start,endTime:ds.end};
      }
    }

    const row={agentId,name:user?.name||agentId,supervisor:user?.supervisor||null,sessions,firstLogin,lastLogout,totalWorked,multiSessions,plannedStart,plannedEnd,plannedMins,alerts:[]};

    if (plannedStart!==null) {
      if (firstLogin>plannedStart+TOLERANCE) {
        row.alerts.push({type:"late_login",msg:`Ingresó ${firstLogin-plannedStart} min tarde (${user.startTime} → real ${hhmm(firstLogin)})`,severity:"warning"});
      }
      const adjustedLogout=lastLogout<plannedStart?lastLogout+1440:lastLogout;
      if (adjustedLogout<plannedEnd-TOLERANCE) {
        row.alerts.push({type:"early_logout",msg:`Se deslogueó ${plannedEnd-adjustedLogout} min antes (salida plan. ${user.endTime} → real ${hhmm(lastLogout)})`,severity:"danger"});
      }
      if (plannedMins>0&&totalWorked<plannedMins-TOLERANCE) {
        const diff=plannedMins-totalWorked;
        const h=Math.floor(diff/60),m=diff%60;
        row.alerts.push({type:"short_hours",msg:`Trabajó ${Math.floor(totalWorked/60)}h${totalWorked%60}m de ${Math.floor(plannedMins/60)}h${plannedMins%60}m planificadas (faltan ${h>0?h+"h":""}${m>0?m+"m":""})`,severity:"danger"});
      }
    }
    // 3 o más sesiones en el día: posibles reconexiones
    if (sessions.length>=3) {
      row.alerts.push({type:"reconnections",msg:`${sessions.length} sesiones en el día — posibles reconexiones o caídas`,severity:"warning"});
    }
    // Sesiones de menos de 5 min: posibles caídas
    const shortDrops=sessions.filter(s=>s.durMins<5&&s.durMins>0);
    if (shortDrops.length>0) {
      row.alerts.push({type:"drops",msg:`${shortDrops.length} sesión(es) menor a 5 min — posibles caídas de sistema`,severity:"info"});
    }

    summary.push(row);
    if (row.alerts.length>0) alerts.push(row);
  });

  summary.sort((a,b)=>b.alerts.length-a.alerts.length);
  const firstDate=fmtDate(col.date>=0?rows.slice(1).find(r=>r?.[col.date])?.[col.date]:null);
  return {summary,alerts,total:Object.keys(byAgent).length,date:firstDate||"desconocida",byHeader:col.byHeader};
};
