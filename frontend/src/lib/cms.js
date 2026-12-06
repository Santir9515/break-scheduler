// Análisis del reporte de logueos de Avaya CMS contra las jornadas planificadas

const hhmm = m => `${Math.floor(m/60).toString().padStart(2,"0")}:${(m%60).toString().padStart(2,"0")}`;

// "H:MM" o "HH:MM" → minutos
const parseT = t => {
  if (!t&&t!==0) return null;
  const parts=String(t).trim().split(":");
  if (parts.length<2) return null;
  return parseInt(parts[0])*60+parseInt(parts[1]);
};

// rows: filas de la hoja (fila 1 = encabezados). Columnas usadas: A agente (legajo o id),
// D login, F logout; G fecha (de la primera fila de datos).
// Devuelve { summary, alerts, total, date }.
export const analyzeCmsRows = (rows,advisors,weekly,dayName) => {
  const advisorMap={};
  advisors.forEach(u=>{ advisorMap[String(u.dni)]=u; advisorMap[String(u.id)]=u; });

  // Sesiones agrupadas por agente
  const byAgent={};
  for (let i=1;i<rows.length;i++){
    const row=rows[i]; if (!row||!row[0]) continue;
    const agentId=String(row[0]).trim();
    const loginM=parseT(row[3]);
    const logoutM=parseT(row[5]);
    if (loginM===null||logoutM===null) continue;
    let dur=logoutM-loginM;
    if (dur<0) dur+=1440;
    if (!byAgent[agentId]) byAgent[agentId]={sessions:[],user:advisorMap[agentId]||null};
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
  return {summary,alerts,total:Object.keys(byAgent).length,date:rows[1]?.[6]||"desconocida"};
};
