import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import CLARO_LOGO from "./assets/claro-logo.jpg";
import VN_LOGO from "./assets/vn-logo.jpg";
import { authAPI, sessionsAPI, usersAPI, breaksAPI, schedulesAPI, plannedAPI, connectSocket, getSocket, disconnectSocket } from "./api";
import { isNominaSheet, parseNominaRows, parseRequiredRows } from "./importers";

// Resume una lista de errores de importación para mostrar en un toast
const resumirErrores = errs => errs.slice(0,3).join(" · ")+(errs.length>3?` · y ${errs.length-3} más`:"");

// ─── Logos ────────────────────────────────────────────────────────────────────

// ─── VN Global Theme ──────────────────────────────────────────────────────────
const C = {
  yellow:       "#F5C800",
  yellowDark:   "#D4AA00",
  yellowLight:  "#FFF8DC",
  yellowBorder: "#E8D878",
  gray900:      "#2D2D2D",
  gray700:      "#555555",
  gray500:      "#8A8A8A",
  gray300:      "#C8C8C8",
  gray100:      "#F5F5F5",
  gray50:       "#FAFAFA",
  white:        "#FFFFFF",
  danger:       "#D64545",
  dangerBg:     "#FEF2F2",
  dangerBorder: "#FCA5A5",
  success:      "#2E7D32",
  successBg:    "#F0FDF4",
  successBorder:"#86EFAC",
  warning:      "#92600A",
  warningLight: "#FEF3C7",
  warningBg:    "#FFFBEB",
  warningBorder:"#FDE68A",
  info:         "#1D5FA8",
  infoBg:       "#EFF6FF",
  infoBorder:   "#BFDBFE",
  border:       "#E5E5E5",
  borderDark:   "#CCCCCC",
  bg:           "#FFFFFF",
  bgSecondary:  "#F7F7F7",
  bgTertiary:   "#EFEFEF",
  text:         "#2D2D2D",
  textSec:      "#717171",
  textTer:      "#A0A0A0",
};

// ─── Constants ────────────────────────────────────────────────────────────────
const DAYS_ES = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"];
const INTERVALS = Array.from({length:48},(_,i)=>`${String(Math.floor(i/2)).padStart(2,"0")}:${i%2===0?"00":"30"}`);
const SK = { U:"bsched_users", S:"bsched_sessions", R:"bsched_required", C:"bsched_config", W:"bsched_weekly" };

// ─── Helpers ──────────────────────────────────────────────────────────────────
const t2m = t => { if(!t) return 0; const [h,m]=String(t).split(":").map(Number); return h*60+(m||0); };
const m2t = m => `${String(Math.floor(((m%1440)+1440)%1440/60)).padStart(2,"0")}:${String(((m%1440)+1440)%1440%60).padStart(2,"0")}`;
const workedMins = (s,e) => { let sm=t2m(s),em=t2m(e); if(em<=sm) em+=1440; return em-sm; };
const lunchFor = (s,e) => Math.floor(workedMins(s,e)/60)*5;
const todayES = () => DAYS_ES[new Date().getDay()];
const nowMins = () => new Date().getHours()*60+new Date().getMinutes();
const ls = {
  g: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  s: (k,v) => localStorage.setItem(k, JSON.stringify(v))
};

// ─── Break Algorithm ──────────────────────────────────────────────────────────
const coveredIdxs = (startM,durM) => {
  const r=[];
  for (let i=Math.floor(startM/30); i<Math.ceil((startM+durM)/30); i++) if(i>=0&&i<48) r.push(i);
  return r;
};
const buildActiveMap = (sessions,excludeId) => {
  const a=new Array(48).fill(0);
  for (const s of sessions) {
    if (!s.active||s.userId===excludeId) continue;
    let sm=t2m(s.startTime),em=t2m(s.endTime);
    if (em<=sm) em+=1440;
    const bsm=s.breakStart?t2m(s.breakStart):null;
    const bem=bsm!=null?bsm+s.lunchMins:null;
    for (let i=0; i<48; i++) {
      const is=i*30;
      if (sm<=is&&is<em) { if (bsm!=null&&bsm<=is&&is<bem) continue; a[i]++; }
    }
  }
  return a;
};
const pickBreak = (userId,startTime,endTime,lunchMins,activeSessions,reqDay) => {
  const sm=t2m(startTime);
  let em=t2m(endTime);
  if (em<=sm) em+=1440;
  if (!lunchMins) return null;
  const earliest=sm+90,latest=em-lunchMins-90;
  if (earliest>latest) { const c=Math.round((sm+em-lunchMins)/2/30)*30; return m2t(Math.max(sm+90,Math.min(c,em-lunchMins-90))); }
  const oa=buildActiveMap(activeSessions,userId);
  let best=null,bestScore=Infinity;
  for (let slot=Math.ceil(earliest/30)*30; slot<=Math.floor(latest/30)*30; slot+=30) {
    if (slot>latest) break;
    let score=0;
    for (const idx of coveredIdxs(slot,lunchMins)) {
      const req=reqDay[INTERVALS[idx]]||0; if (!req) continue;
      const after=oa[idx];
      if (after<req) score+=(req-after)*1000; else if (after===req) score+=1;
    }
    if (score<bestScore) { bestScore=score; best=slot; }
  }
  return best!=null?m2t(best):m2t(Math.ceil(earliest/30)*30);
};

// ─── Auto-reassign on logout ──────────────────────────────────────────────────
const reassignPendingBreaks = (leavingSessionId) => {
  const all=ls.g(SK.S)||[];
  const reqData=ls.g(SK.R)||{};
  const today=todayES();
  const reqDay=reqData[today]||{};
  const nm=nowMins();
  const remaining=all.filter(s=>s.active&&s.id!==leavingSessionId);
  const changed=[];
  const updated=all.map(s=>{
    if (!s.active||s.id===leavingSessionId) return s;
    const breakNotStarted=!s.breakStart||(s.breakStart&&t2m(s.breakStart)>nm);
    if (breakNotStarted) {
      const nb=pickBreak(s.userId,s.startTime,s.endTime,s.lunchMins,remaining,reqDay);
      const didChange=nb!==s.breakStart;
      if (didChange) changed.push({...s,breakStart:nb,breakAssigned:true});
      return {...s,breakStart:nb,breakAssigned:true};
    }
    return s;
  });
  ls.s(SK.S,updated);
  return changed;
};

// ─── Storage Init ─────────────────────────────────────────────────────────────
const initStorage = () => {
  if (!ls.g(SK.U)) ls.s(SK.U,[]);
  if (!ls.g(SK.S)) ls.s(SK.S,[]);
  if (!ls.g(SK.C)) ls.s(SK.C,{alertEmails:[]});
  if (!ls.g(SK.W)) ls.s(SK.W,{});
};

// ─── Design Helpers ───────────────────────────────────────────────────────────
const card = {background:C.white,border:`1px solid ${C.border}`,borderRadius:10,padding:"1rem 1.25rem",boxShadow:"0 1px 3px rgba(0,0,0,0.05)"};
const metric = {background:C.bgSecondary,borderRadius:8,padding:"1rem",border:`1px solid ${C.border}`};
const btn = (v="") => ({
  padding:"7px 16px",borderRadius:6,
  border:v==="primary"?"none":v==="yellow"?"none":`1px solid ${C.borderDark}`,
  background:v==="primary"?C.gray900:v==="yellow"?C.yellow:v==="danger"?C.dangerBg:"transparent",
  color:v==="primary"?C.white:v==="yellow"?C.gray900:v==="danger"?C.danger:C.gray700,
  cursor:"pointer",fontSize:13,fontWeight:v==="primary"||v==="yellow"?500:400,
  transition:"opacity .15s"
});
const inp = {background:C.white,border:`1px solid ${C.borderDark}`,borderRadius:6,color:C.text,padding:"8px 10px",fontSize:13,outline:"none",width:"100%",boxSizing:"border-box"};
const tH = {padding:"9px 12px",textAlign:"left",fontSize:12,color:C.textSec,fontWeight:500,borderBottom:`1px solid ${C.border}`,background:C.bgSecondary};
const tD = {padding:"9px 12px",borderBottom:`1px solid ${C.bgSecondary}`,fontSize:13,color:C.text};

const badgeStyle = t => ({
  fontSize:11,padding:"2px 8px",borderRadius:4,fontWeight:500,
  background:t==="success"?C.successBg:t==="danger"?C.dangerBg:t==="warning"?C.warningBg:t==="yellow"?C.yellowLight:C.infoBg,
  color:t==="success"?C.success:t==="danger"?C.danger:t==="warning"?C.warning:t==="yellow"?C.yellowDark:C.info,
  border:`1px solid ${t==="success"?C.successBorder:t==="danger"?C.dangerBorder:t==="warning"?C.warningBorder:t==="yellow"?C.yellowBorder:C.infoBorder}`
});

// ─── Toast ────────────────────────────────────────────────────────────────────
function Toast({msg,type="success"}) {
  const bg=type==="error"?C.dangerBg:type==="warning"?C.warningBg:C.successBg;
  const color=type==="error"?C.danger:type==="warning"?C.warning:C.success;
  const border=type==="error"?C.dangerBorder:type==="warning"?C.warningBorder:C.successBorder;
  return (
    <div style={{position:"fixed",top:16,right:16,zIndex:9999,background:bg,color,border:`1px solid ${border}`,borderRadius:8,padding:"12px 18px",fontSize:13,maxWidth:340,boxShadow:"0 4px 12px rgba(0,0,0,0.12)",fontWeight:500}}>
      {msg}
    </div>
  );
}

// ─── Advisor Break Reassigned Modal ───────────────────────────────────────────
function BreakReassignedModal({session,onClose}) {
  if (!session?.breakStart) return null;
  const breakEnd=m2t(t2m(session.breakStart)+session.lunchMins);
  return (
    <div style={{position:"fixed",inset:0,zIndex:9998,background:"rgba(0,0,0,0.5)",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"}}>
      <div style={{background:C.white,borderRadius:12,padding:"2rem",maxWidth:420,width:"100%",boxShadow:"0 20px 60px rgba(0,0,0,0.3)",textAlign:"center"}}>
        <div style={{width:64,height:64,borderRadius:"50%",background:C.yellowLight,border:`2px solid ${C.yellowBorder}`,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 1rem",fontSize:28}}>
          🔔
        </div>
        <div style={{fontSize:18,fontWeight:600,marginBottom:8,color:C.gray900}}>Tu almuerzo fue reasignado</div>
        <div style={{fontSize:13,color:C.textSec,marginBottom:"1.5rem"}}>
          Debido a un cambio en el equipo, el sistema ajustó tu horario de almuerzo para mantener la cobertura.
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:"1.5rem"}}>
          <div style={{...metric,textAlign:"center"}}>
            <div style={{fontSize:11,color:C.textSec,marginBottom:4}}>Nuevo inicio</div>
            <div style={{fontSize:28,fontWeight:600,color:C.gray900}}>{session.breakStart}</div>
          </div>
          <div style={{...metric,textAlign:"center"}}>
            <div style={{fontSize:11,color:C.textSec,marginBottom:4}}>Nuevo fin</div>
            <div style={{fontSize:28,fontWeight:600,color:C.gray900}}>{breakEnd}</div>
          </div>
        </div>
        <button onClick={onClose} style={{...btn("yellow"),padding:"10px 32px",fontSize:14}}>Entendido</button>
      </div>
    </div>
  );
}

// ─── Schedule Confirm Modal ──────────────────────────────────────────────────
function ScheduleConfirmModal({user, todaySchedule, onConfirm, onClose}) {
  const [start, setStart] = useState(todaySchedule?.start || user.startTime || "");
  const [end, setEnd]     = useState(todaySchedule?.end   || user.endTime   || "");
  const isOff = todaySchedule === "OFF";

  const lunch = start && end ? lunchFor(start, end) : 0;

  if (isOff) return (
    <div style={{position:"fixed",inset:0,zIndex:9998,background:"rgba(0,0,0,0.5)",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"}}>
      <div style={{background:C.white,borderRadius:12,padding:"2rem",maxWidth:400,width:"100%",textAlign:"center",boxShadow:"0 20px 60px rgba(0,0,0,0.3)"}}>
        <div style={{fontSize:40,marginBottom:12}}>😴</div>
        <div style={{fontSize:18,fontWeight:600,marginBottom:8,color:C.gray900}}>Hoy es tu día de franco</div>
        <div style={{fontSize:13,color:C.textSec,marginBottom:"1.5rem"}}>Según la planificación semanal, hoy no tenés jornada asignada.</div>
        <div style={{display:"flex",gap:8,justifyContent:"center"}}>
          <button onClick={()=>onConfirm(start||user.startTime, end||user.endTime)} style={{...btn(),fontSize:13}}>Igual estoy trabajando</button>
          <button onClick={onClose} style={{...btn("primary"),fontSize:13}}>Entendido</button>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{position:"fixed",inset:0,zIndex:9998,background:"rgba(0,0,0,0.5)",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"}}>
      <div style={{background:C.white,borderRadius:12,padding:"2rem",maxWidth:440,width:"100%",boxShadow:"0 20px 60px rgba(0,0,0,0.3)"}}>
        <div style={{fontSize:17,fontWeight:600,marginBottom:4,color:C.gray900}}>Confirmá tu jornada de hoy</div>
        <div style={{fontSize:12,color:C.textSec,marginBottom:"1.5rem"}}>
          Si tu horario cambió respecto a la planificación, modificalo acá. El sistema usará estos datos para asignar tu break.
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
          <div>
            <div style={{fontSize:12,color:C.textSec,marginBottom:4,fontWeight:500}}>Entrada</div>
            <input type="time" value={start} onChange={e=>setStart(e.target.value)}
              style={{...inp,width:"100%",boxSizing:"border-box"}}/>
          </div>
          <div>
            <div style={{fontSize:12,color:C.textSec,marginBottom:4,fontWeight:500}}>Salida</div>
            <input type="time" value={end} onChange={e=>setEnd(e.target.value)}
              style={{...inp,width:"100%",boxSizing:"border-box"}}/>
          </div>
        </div>
        {start&&end&&(
          <div style={{background:C.yellowLight,border:`1px solid ${C.yellowBorder}`,borderRadius:6,padding:"8px 12px",fontSize:12,marginBottom:"1.25rem",color:C.gray700}}>
            Jornada: {start} → {end} · Almuerzo asignado: <strong>{lunch} min</strong>
            {todaySchedule&&todaySchedule!=="OFF"&&(start!==todaySchedule.start||end!==todaySchedule.end)&&(
              <span style={{color:C.warning,marginLeft:8}}>⚠ Diferente a la planificación ({todaySchedule.start}–{todaySchedule.end})</span>
            )}
          </div>
        )}
        <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
          <button onClick={onClose} style={{...btn(),fontSize:13}}>Cancelar</button>
          <button onClick={()=>onConfirm(start,end)} disabled={!start||!end}
            style={{...btn("yellow"),fontSize:13,opacity:start&&end?1:0.5}}>
            Confirmar y entrar
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── App Root ─────────────────────────────────────────────────────────────────
export default function App() {
  const [auth,setAuth]=useState(null);
  const [ready,setReady]=useState(false);
  const [pendingLogin,setPendingLogin]=useState(null); // {user, todaySchedule}

  useEffect(()=>{
    initStorage(); // keep localStorage for offline fallback during migration
    const token=localStorage.getItem("bsched_token");
    if (token) {
      // Validate token with backend
      authAPI.me().then(user=>{
        const savedAuth=JSON.parse(sessionStorage.getItem("bsched_auth")||"null");
        setAuth(savedAuth || {user, sessionId: null});
        connectSocket();
      }).catch(()=>{
        // Token inválido o vencido: volver al login
        localStorage.removeItem("bsched_token");
        sessionStorage.removeItem("bsched_auth");
      }).finally(()=>setReady(true));
    } else {
      sessionStorage.removeItem("bsched_auth");
      setReady(true);
    }
  },[]);

  const login=useCallback((user,sessionId)=>{
    const a={user,sessionId};
    setAuth(a);
    sessionStorage.setItem("bsched_auth",JSON.stringify(a));
    connectSocket();
  },[]);

  // Called from LoginPage after API login succeeds
  const requestLogin=useCallback((user, todaySchedule)=>{
    if (user.role!=="advisor") { login(user, null); return; }
    setPendingLogin({user, todaySchedule});
  },[login]);

  const confirmSchedule=useCallback(async (user, actualStart, actualEnd)=>{
    setPendingLogin(null);
    try {
      const session = await sessionsAPI.create(
        actualStart, actualEnd,
        user.startTime || actualStart,
        user.endTime || actualEnd
      );
      login(user, session.id);
    } catch(err) {
      // Sin conexión o error del servidor: no se crea ninguna sesión local, se vuelve a pedir la confirmación
      window.alert(err?.error || "No se pudo iniciar la sesión. Verificá tu conexión e intentá de nuevo.");
      setPendingLogin({user, todaySchedule:{start:actualStart,end:actualEnd}});
    }
  },[login]);

  const logout=useCallback(async ()=>{
    if (auth?.sessionId) {
      // El servidor cierra la sesión y reasigna los breaks pendientes del resto
      try { await sessionsAPI.end(auth.sessionId); } catch {}
    }
    authAPI.logout();
    sessionStorage.removeItem("bsched_auth");
    setAuth(null);
  },[auth]);

  if (!ready) return null;

  if (pendingLogin) return (
    <ScheduleConfirmModal
      user={pendingLogin.user}
      todaySchedule={pendingLogin.todaySchedule}
      onConfirm={(s,e)=>confirmSchedule(pendingLogin.user,s,e)}
      onClose={()=>setPendingLogin(null)}
    />
  );

  if (!auth) return <LoginPage onLogin={requestLogin}/>;
  if (auth.user.role==="supervisor") return <SupervisorView auth={auth} onLogout={logout}/>;
  return <AdvisorView auth={auth} onLogout={logout}/>;
}

// ─── Login ────────────────────────────────────────────────────────────────────
function LoginPage({onLogin}) {
  const [dni,setDni]=useState("");
  const [pwd,setPwd]=useState("");
  const [err,setErr]=useState("");
  const [loading,setLoading]=useState(false);

  const submit=async ()=>{
    setErr(""); if (!dni.trim()||!pwd.trim()) { setErr("Ingresá tu legajo y contraseña"); return; }
    setLoading(true);
    try {
      // Try API first
      const { user, todaySchedule } = await authAPI.login(dni.trim(), pwd);
      onLogin(user, todaySchedule);
    } catch(err) {
      setErr(err?.error || (err?.code==="ERR_NETWORK"||err?.message ? "No se pudo conectar con el servidor" : "Legajo o contraseña incorrectos"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"2rem",background:C.bgSecondary,fontFamily:"system-ui,sans-serif"}}>
      <div style={{width:"100%",maxWidth:400}}>
        {/* Logos */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:16,marginBottom:"2rem"}}>
          <img src={CLARO_LOGO} alt="Claro" style={{height:44,borderRadius:6}}/>
          <div style={{width:1,height:36,background:C.border}}/>
          <img src={VN_LOGO} alt="VN Global" style={{height:36}}/>
        </div>
        <div style={{...card,padding:"2rem"}}>
          <div style={{textAlign:"center",marginBottom:"1.5rem"}}>
            <div style={{fontSize:20,fontWeight:600,color:C.gray900,marginBottom:4}}>Break Scheduler</div>
            <div style={{fontSize:13,color:C.textSec}}>Ingresá con tu legajo y contraseña</div>
          </div>
          <div style={{marginBottom:14}}>
            <label style={{display:"block",fontSize:12,color:C.textSec,marginBottom:5,fontWeight:500}}>Legajo / Usuario</label>
            <input value={dni} onChange={e=>setDni(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submit()} placeholder="Ej: 12345678" style={inp}/>
          </div>
          <div style={{marginBottom:18}}>
            <label style={{display:"block",fontSize:12,color:C.textSec,marginBottom:5,fontWeight:500}}>Contraseña</label>
            <input type="password" value={pwd} onChange={e=>setPwd(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submit()} placeholder="••••••" style={inp}/>
          </div>
          {err&&<div style={{fontSize:12,color:C.danger,marginBottom:12,background:C.dangerBg,padding:"8px 10px",borderRadius:6}}>{err}</div>}
          <button onClick={submit} disabled={loading} style={{...btn("primary"),width:"100%",padding:"11px",fontSize:14,opacity:loading?0.7:1}}>
            {loading?"Ingresando...":"Ingresar"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Advisor View ─────────────────────────────────────────────────────────────
function AdvisorView({auth,onLogout}) {
  const [session,setSession]=useState(null);
  const [tick,setTick]=useState(0);
  const [toast,setToast]=useState(null);
  const [showReassignModal,setShowReassignModal]=useState(false);
  const assigned=useRef(false);
  const prevBreak=useRef(undefined);

  const showToast=useCallback((msg,type="success")=>{ setToast({msg,type}); setTimeout(()=>setToast(null),6000); },[]);

  // Map API session format to internal format
  const mapApiSession = useCallback((apiSess) => {
    if (!apiSess) return null;
    return {
      id:           apiSess.id,
      userId:       apiSess.user_id,
      name:         auth.user.name,
      dni:          auth.user.dni,
      email:        auth.user.email||"",
      startTime:    apiSess.actual_start?.slice(0,5),
      endTime:      apiSess.actual_end?.slice(0,5),
      lunchMins:    apiSess.lunch_mins,
      plannedStart: apiSess.planned_start?.slice(0,5),
      plannedEnd:   apiSess.planned_end?.slice(0,5),
      loginTime:    apiSess.login_time||apiSess.created_at,
      active:       apiSess.active,
      breakStart:   apiSess.break_start?.slice(0,5)||null,
      breakEnd:     apiSess.break_end?.slice(0,5)||null,
      breakAssigned:!!apiSess.break_start,
      day:          todayES(),
    };
  },[auth.user]);

  const syncSession=useCallback(async ()=>{
    try {
      const apiSess = await sessionsAPI.me();
      const s = mapApiSession(apiSess);
      if (s) {
        // Detect break reassignment via Socket
        if (prevBreak.current!==undefined && s.breakStart!==prevBreak.current && s.breakStart!==null) {
          setShowReassignModal(true);
          if (s.email) {
            const breakEnd=s.breakEnd||m2t(t2m(s.breakStart)+s.lunchMins);
            const subj=encodeURIComponent("Tu almuerzo fue reasignado — Break Scheduler");
            const body=encodeURIComponent(`Hola ${s.name},

Tu almuerzo fue reasignado.

Nuevo horario: ${s.breakStart} — ${breakEnd}

Break Scheduler · VN Global`);
            window.open(`mailto:${s.email}?subject=${subj}&body=${body}`,"_blank");
          }
        }
        prevBreak.current=s.breakStart;
        setSession(s);
      }
      return s;
    } catch {
      return null; // sin conexión: se mantiene lo último mostrado y se reintenta en el próximo ciclo
    }
  },[auth.sessionId, auth.user, mapApiSession]);

  useEffect(()=>{
    syncSession();

    // Socket.io: listen for break assignment events
    const socket=getSocket();
    if (socket) {
      socket.on("break:assigned", async (data)=>{
        if (data.userId===auth.user.id) {
          await syncSession();
          showToast(`Tu almuerzo fue asignado: ${data.breakStart} — ${data.breakEnd}`);
        }
      });
    }

    // Polling every 30s as fallback + auto-assign trigger
    const interval=setInterval(async ()=>{
      setTick(t=>t+1);
      const s=await syncSession();
      if (s&&s.active&&!s.breakAssigned&&!assigned.current) {
        const elapsed=(Date.now()-new Date(s.loginTime))/60000;
        if (elapsed>=30) {
          assigned.current=true;
          try {
            // Ask backend to assign break
            const brk=await breaksAPI.assign(s.id);
            const nb=brk.break_start?.slice(0,5);
            const end=brk.break_end?.slice(0,5)||m2t(t2m(nb)+s.lunchMins);
            prevBreak.current=nb;
            setSession(prev=>({...prev,breakStart:nb,breakEnd:end,breakAssigned:true}));
            showToast(`Tu almuerzo fue asignado: ${nb} — ${end}`);
            if (s.email) {
              const subj=encodeURIComponent("Tu almuerzo fue asignado — Break Scheduler");
              const body=encodeURIComponent(`Hola ${s.name},

Tu almuerzo fue asignado.

Horario: ${nb} — ${end} (${s.lunchMins} min)

Break Scheduler · VN Global`);
              window.open(`mailto:${s.email}?subject=${subj}&body=${body}`,"_blank");
            }
          } catch {
            assigned.current=false; // reintenta en el próximo ciclo
          }
        }
      }
    },30000);

    return ()=>{
      clearInterval(interval);
      if (socket) socket.off("break:assigned");
    };
  },[syncSession,showToast,auth.user.id]);

  const now=new Date();
  const nm=nowMins();
  const minsUntil=useMemo(()=>{
    if (!session||session.breakAssigned) return null;
    return Math.max(0,Math.ceil(30-(Date.now()-new Date(session.loginTime))/60000));
  },[session,tick]);

  const breakEnd=session?.breakStart?m2t(t2m(session.breakStart)+session.lunchMins):null;
  const bsm=session?.breakStart?t2m(session.breakStart):null;
  const isOnBreak=bsm!=null&&nm>=bsm&&nm<bsm+session.lunchMins;
  const isBreakSoon=!isOnBreak&&bsm!=null&&bsm>nm&&bsm-nm<=15;
  const loginT=session?new Date(session.loginTime):null;
  const wH=session?(workedMins(session.startTime,session.endTime)/60).toFixed(1):0;
  const progress=session?.breakAssigned?100:Math.min(100,Math.round(((30-(minsUntil||30))/30)*100));

  if (!session) return <div style={{padding:"2rem",textAlign:"center",color:C.textSec,fontFamily:"system-ui,sans-serif"}}>Cargando sesión...</div>;

  return (
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column",fontFamily:"system-ui,sans-serif",color:C.text,background:C.bgSecondary}}>
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}
      {showReassignModal&&<BreakReassignedModal session={session} onClose={()=>setShowReassignModal(false)}/>}

      {/* Header */}
      <div style={{background:C.gray900,color:C.white,display:"flex",alignItems:"center",justifyContent:"space-between",padding:"0.875rem 1.25rem"}}>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
          <img src={CLARO_LOGO} alt="Claro" style={{height:32,borderRadius:4}}/>
          <div style={{width:1,height:24,background:"rgba(255,255,255,0.2)"}}/>
          <img src={VN_LOGO} alt="VN Global" style={{height:26,background:"#fff",borderRadius:4,padding:2}}/>
          <div style={{width:1,height:24,background:"rgba(255,255,255,0.2)"}}/>
          <span style={{fontSize:13,fontWeight:500,color:C.yellow}}>Break Scheduler</span>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:16}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div style={{width:34,height:34,borderRadius:"50%",background:C.yellow,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:600,color:C.gray900}}>
              {session.name.split(" ").map(n=>n[0]).slice(0,2).join("")}
            </div>
            <div>
              <div style={{fontWeight:500,fontSize:13}}>{session.name}</div>
              <div style={{fontSize:11,color:"rgba(255,255,255,0.6)"}}>Legajo {session.dni}</div>
            </div>
          </div>
          <div style={{textAlign:"right"}}>
            <div style={{fontSize:18,fontWeight:600,color:C.yellow}}>{now.toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"})}</div>
            <div style={{fontSize:11,color:"rgba(255,255,255,0.6)"}}>Login: {loginT?.toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"})}</div>
          </div>
          <button onClick={onLogout} style={{...btn(),background:"rgba(255,255,255,0.1)",color:C.white,border:"1px solid rgba(255,255,255,0.2)",fontSize:12}}>Cerrar sesión</button>
        </div>
      </div>

      <div style={{flex:1,padding:"1.25rem",maxWidth:620,margin:"0 auto",width:"100%",boxSizing:"border-box"}}>
        {/* Alerts */}
        {isOnBreak&&(
          <div style={{background:C.successBg,border:`2px solid ${C.successBorder}`,borderRadius:10,padding:"1rem 1.25rem",marginBottom:"1rem"}}>
            <div style={{fontSize:16,fontWeight:600,color:C.success,marginBottom:4}}>Es hora de tu almuerzo 🍽️</div>
            <div style={{fontSize:13,color:C.success}}>Tenés hasta las {breakEnd}. ¡Que disfrutes!</div>
          </div>
        )}
        {isBreakSoon&&(
          <div style={{background:C.warningBg,border:`2px solid ${C.warningBorder}`,borderRadius:10,padding:"1rem 1.25rem",marginBottom:"1rem"}}>
            <div style={{fontSize:14,fontWeight:600,color:C.warning}}>Tu almuerzo comienza en menos de 15 minutos ⏰</div>
            <div style={{fontSize:12,color:C.warning,marginTop:4}}>Preparate para salir a las {session.breakStart}</div>
          </div>
        )}

        {/* Jornada */}
        <div style={{...card,marginBottom:"1.25rem"}}>
          <div style={{fontSize:12,color:C.textSec,marginBottom:"1rem",fontWeight:600,textTransform:"uppercase",letterSpacing:.5}}>Tu jornada de hoy · {todayES()}</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:10}}>
            {[{l:"Entrada",v:session.startTime},{l:"Salida",v:session.endTime},{l:"Horas",v:`${wH}h`},{l:"Almuerzo",v:`${session.lunchMins}m`}].map(({l,v})=>(
              <div key={l} style={metric}>
                <div style={{fontSize:11,color:C.textSec,marginBottom:4,fontWeight:500}}>{l}</div>
                <div style={{fontSize:20,fontWeight:600,color:C.gray900}}>{v}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Break card */}
        <div style={card}>
          <div style={{fontSize:12,fontWeight:600,color:C.textSec,marginBottom:"1rem",textTransform:"uppercase",letterSpacing:.5}}>Almuerzo asignado</div>
          {session.breakAssigned&&session.breakStart?(
            <div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12,marginBottom:"1rem"}}>
                {[{l:"Inicio",v:session.breakStart},{l:"Fin",v:breakEnd},{l:"Duración",v:`${session.lunchMins} min`}].map(({l,v})=>(
                  <div key={l} style={{...metric,background:isOnBreak?C.successBg:C.bgSecondary,border:`1px solid ${isOnBreak?C.successBorder:C.border}`,textAlign:"center"}}>
                    <div style={{fontSize:11,color:isOnBreak?C.success:C.textSec,marginBottom:4,fontWeight:500}}>{l}</div>
                    <div style={{fontSize:26,fontWeight:700,color:isOnBreak?C.success:C.gray900}}>{v}</div>
                  </div>
                ))}
              </div>
              <div style={{fontSize:12,color:C.textTer,paddingTop:"0.75rem",borderTop:`1px solid ${C.border}`}}>
                Horario optimizado para minimizar el impacto en la cobertura del equipo
              </div>
            </div>
          ):(
            <div style={{textAlign:"center",padding:"1.5rem 0"}}>
              <div style={{position:"relative",display:"inline-flex",alignItems:"center",justifyContent:"center",marginBottom:"1rem"}}>
                <svg width="110" height="110" viewBox="0 0 110 110">
                  <circle cx="55" cy="55" r="48" fill="none" stroke={C.bgTertiary} strokeWidth="6"/>
                  <circle cx="55" cy="55" r="48" fill="none" stroke={C.yellow} strokeWidth="6"
                    strokeDasharray={`${2*Math.PI*48*progress/100} ${2*Math.PI*48}`}
                    strokeLinecap="round" strokeDashoffset={2*Math.PI*48*0.25}
                    style={{transition:"stroke-dasharray 1s ease"}}/>
                </svg>
                <div style={{position:"absolute",textAlign:"center"}}>
                  <div style={{fontSize:26,fontWeight:700,color:C.gray900}}>{minsUntil}</div>
                  <div style={{fontSize:10,color:C.textSec}}>min</div>
                </div>
              </div>
              <div style={{fontSize:14,fontWeight:600,marginBottom:6,color:C.gray900}}>
                {minsUntil===0?"Asignando tu break...":"Tiempo para asignación"}
              </div>
              <div style={{fontSize:12,color:C.textSec}}>El sistema asigna tu almuerzo 30 minutos después del login</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Supervisor View ──────────────────────────────────────────────────────────
// ─── Sortable table hook ─────────────────────────────────────
function useSort(data, defaultKey='', defaultDir='asc') {
  const [sortKey, setSortKey] = useState(defaultKey);
  const [sortDir, setSortDir] = useState(defaultDir);

  const toggle = useCallback((key) => {
    setSortKey(prev => {
      if (prev === key) { setSortDir(d => d==='asc'?'desc':'asc'); return prev; }
      setSortDir('asc'); return key;
    });
  }, []);

  const sorted = useMemo(() => {
    if (!sortKey || !data?.length) return data || [];
    return [...data].sort((a, b) => {
      let av = a[sortKey] ?? '', bv = b[sortKey] ?? '';
      const an = parseFloat(av), bn = parseFloat(bv);
      const cmp = !isNaN(an)&&!isNaN(bn) ? an-bn : String(av).localeCompare(String(bv),'es',{sensitivity:'base'});
      return sortDir==='asc' ? cmp : -cmp;
    });
  }, [data, sortKey, sortDir]);

  // Returns props for a <th> element — avoids returning unstable React components
  const thProps = useCallback((col, style={}) => ({
    onClick: () => toggle(col),
    style: {...style, cursor:'pointer', userSelect:'none', whiteSpace:'nowrap'},
    'data-sort': col,
  }), [toggle]);

  const icon = (col) => <span style={{opacity:sortKey===col?1:0.3,marginLeft:4,fontSize:10}}>
    {sortKey===col?(sortDir==='asc'?'↑':'↓'):'↕'}
  </span>;

  return { sorted, sortKey, sortDir, thProps, icon };
}

// ─── PlannedBreakRow — isolated so useState is at component level ─
function PlannedBreakRow({b, i, onAdjust}) {
  const [editBreak, setEditBreak] = useState(b.break_start?.slice(0,5)||"");
  const endMins = editBreak
    ? (parseInt(editBreak.split(":")[0]||0)*60 + parseInt(editBreak.split(":")[1]||0) + b.lunch_mins) % 1440
    : null;
  const breakEnd = endMins!=null
    ? `${String(Math.floor(endMins/60)).padStart(2,"0")}:${String(endMins%60).padStart(2,"0")}`
    : "—";
  return (
    <tr style={{background:b.reassigned?C.warningLight:i%2===0?C.bgSecondary:"transparent"}}>
      <td style={{padding:"8px 10px",fontSize:12,fontWeight:500}}>{b.name}</td>
      <td style={{padding:"8px 10px",fontSize:12,color:C.textSec}}>{b.dni}</td>
      <td style={{padding:"8px 10px",fontSize:12}}>{b.start_time?.slice(0,5)}</td>
      <td style={{padding:"8px 10px",fontSize:12}}>{b.end_time?.slice(0,5)}</td>
      <td style={{padding:"8px 10px"}}>
        <input type="time" value={editBreak} onChange={e=>setEditBreak(e.target.value)}
          style={{border:`1px solid ${C.border}`,borderRadius:4,padding:"2px 6px",fontSize:12,width:90}}/>
      </td>
      <td style={{padding:"8px 10px",fontSize:12,color:C.textSec}}>{breakEnd}</td>
      <td style={{padding:"8px 10px",fontSize:12}}>{b.lunch_mins} min</td>
      <td style={{padding:"8px 10px"}}>
        {editBreak!==b.break_start?.slice(0,5)&&(
          <button onClick={()=>onAdjust(b.id,editBreak,b.lunch_mins)}
            style={{padding:"3px 8px",borderRadius:4,border:"none",cursor:"pointer",fontSize:11,background:"#3b82f6",color:"#fff"}}>
            Guardar
          </button>
        )}
      </td>
    </tr>
  );
}

function SupervisorView({auth,onLogout}) {
  const [tab,setTab]=useState("dashboard");
  const [sessions,setSessions]=useState([]);
  const [users,setUsers]=useState([]);
  const [required,setRequired]=useState(null);
  const [config,setConfig]=useState({alertEmails:[]});
  const [toast,setToast]=useState(null);
  const [xlsxReady,setXlsxReady]=useState(false);
  const [selectedDay,setSelectedDay]=useState(todayES());
  const [newAdv,setNewAdv]=useState({name:"",dni:"",password:"",email:"",supervisor:"",startTime:"",endTime:""});
  const [editAdv,setEditAdv]=useState(null);
  const [emailInput,setEmailInput]=useState("");
  const [cmsData,setCmsData]=useState(null);
  const [gmailLoading,setGmailLoading]=useState(false);
  const [pendingAlerts,setPendingAlerts]=useState([]);
  const [plannedBreaks,setPlannedBreaks]=useState([]);
  const [plannedDate,setPlannedDate]=useState(()=>{ const d=new Date(); d.setDate(d.getDate()+1); return d.toISOString().slice(0,10); });
  const [loadingPlanned,setLoadingPlanned]=useState(false);
  const [generatingPlanned,setGeneratingPlanned]=useState(false);
  const [bTab,setBTab]=useState("today");
  // Sort hooks — all at component level (Rules of Hooks)
  const [weekly,setWeekly]=useState({});
  const [offline,setOffline]=useState(false);
  const logueoRef=useRef(null);
  const claroRef=useRef(null);
  const jornadasRef=useRef(null);

  const showToast=useCallback((msg,type="success")=>{ setToast({msg,type}); setTimeout(()=>setToast(null),3500); },[]);

  useEffect(()=>{
    if (window.XLSX) { setXlsxReady(true); return; }
    const s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    s.onload=()=>setXlsxReady(true);
    document.head.appendChild(s);
  },[]);

  const syncData=useCallback(async (full=true)=>{
    const DAYS=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    try {
      // Cada 10 s solo sesiones; usuarios, requerido y jornadas se refrescan 1 vez por minuto
      const [apiSessions, apiUsers, apiRequired, apiWeekly] = await Promise.all([
        sessionsAPI.list(),
        full?usersAPI.list():null,
        full?schedulesAPI.required():null,
        full?schedulesAPI.weeklyAll():null,
      ]);
      setSessions(apiSessions.map(s=>({
        id:           s.id,
        userId:       s.user_id,
        name:         s.name,
        dni:          s.dni,
        email:        s.email||"",
        startTime:    s.actual_start?.slice(0,5),
        endTime:      s.actual_end?.slice(0,5),
        lunchMins:    s.lunch_mins,
        plannedStart: s.planned_start?.slice(0,5),
        plannedEnd:   s.planned_end?.slice(0,5),
        loginTime:    s.login_time||s.created_at,
        active:       s.active,
        breakStart:   s.break_start?.slice(0,5)||null,
        breakEnd:     s.break_end?.slice(0,5)||null,
        breakAssigned:!!s.break_start,
        day:          DAYS[new Date(String(s.day_date).slice(0,10)+"T12:00:00").getDay()],
        supervisorName: s.supervisor_name,
      })));
      if (apiUsers) setUsers(apiUsers);
      if (apiRequired) setRequired(apiRequired);
      if (apiWeekly) setWeekly(apiWeekly);
      setOffline(false);
    } catch {
      setOffline(true);
    }
    if (full) {
      setConfig(ls.g(SK.C)||{alertEmails:[]});
      setPendingAlerts(ls.g("bsched_pending_alerts")||[]);
    }
  },[]);

  const loadPlannedBreaks = useCallback(async (date) => {
    setLoadingPlanned(true);
    try {
      const { breaks } = await plannedAPI.list(date);
      setPlannedBreaks(breaks || []);
    } catch(err) {
      console.error('Error loading planned breaks:', err);
      setPlannedBreaks([]);
    } finally { setLoadingPlanned(false); }
  }, []);

  const generatePlannedBreaks = useCallback(async (date) => {
    setGeneratingPlanned(true);
    try {
      const data = await plannedAPI.generate(date);
      showToast(`✅ ${data.total} breaks planificados para ${data.dayName}`);
      await loadPlannedBreaks(date);
    } catch(err) {
      showToast(err?.error || 'Error al generar breaks', 'error');
    } finally { setGeneratingPlanned(false); }
  }, [loadPlannedBreaks, showToast]);

  const adjustPlannedBreak = useCallback(async (breakId, breakStart, lunchMins) => {
    try {
      await plannedAPI.adjust(breakId, breakStart, lunchMins);
      showToast('Break ajustado');
      await loadPlannedBreaks(plannedDate);
    } catch(err) {
      showToast(err?.error || 'Error al ajustar break', 'error');
    }
  }, [plannedDate, loadPlannedBreaks, showToast]);

  useEffect(()=>{
    syncData(true);
    const t=setInterval(()=>syncData(false),10000);
    const tFull=setInterval(()=>syncData(true),60000);
    // WebSocket events — update in real time
    const socket=getSocket();
    const onEvent=()=>syncData(false);
    if (socket) {
      socket.on("session:ended", onEvent);
      socket.on("break:assigned", onEvent);
    }
    return ()=>{
      clearInterval(t);
      clearInterval(tFull);
      if (socket) {
        socket.off("session:ended", onEvent);
        socket.off("break:assigned", onEvent);
      }
    };
  },[syncData]);

  const activeSessions=useMemo(()=>sessions.filter(s=>s.active),[sessions]);
  const advisors=useMemo(()=>users.filter(u=>u.role==="advisor"),[users]);
  const reqForDay=useMemo(()=>required?.[selectedDay]||{},[required,selectedDay]);

  const compliance=useMemo(()=>INTERVALS.map((interval,idx)=>{
    const req=reqForDay[interval]||0;
    const is=idx*30;
    let active=0;
    for (const s of activeSessions) {
      let sm=t2m(s.startTime),em=t2m(s.endTime);
      if (em<=sm) em+=1440;
      if (sm<=is&&is<em) {
        if (s.breakStart) { const bsm=t2m(s.breakStart),bem=bsm+s.lunchMins; if (!(bsm<=is&&is<bem)) active++; }
        else active++;
      }
    }
    const comp=req>0?Math.round(active/req*1000)/10:null;
    return {interval,required:req,active,compliance:comp};
  }),[activeSessions,reqForDay]);

  const isViewingToday = selectedDay===todayES();

  // ── Today: mix active sessions + planned schedules for not-yet-logged advisors ──
  // ── Future days: pure planned schedule projection ────────────────────────────────
  const mixedCompliance=useMemo(()=>{
    return INTERVALS.map((interval,idx)=>{
      const req=reqForDay[interval]||0;
      const is=idx*30;
      const loggedUserIds=new Set(activeSessions.map(s=>s.userId));

      // Real: only logged-in sessions
      let real=0;
      for (const s of activeSessions) {
        let sm=t2m(s.startTime),em=t2m(s.endTime);
        if (em<=sm) em+=1440;
        if (sm<=is&&is<em) {
          if (s.breakStart) { const bsm=t2m(s.breakStart),bem=bsm+s.lunchMins; if (bsm<=is&&is<bem) continue; }
          real++;
        }
      }

      // Planned: all scheduled advisors for this day (or this day's future projection)
      let planned=0;
      advisors.forEach(u=>{
        const ws=weekly[String(u.dni)]||{};
        const ds=ws[selectedDay];
        if (!ds||ds==="OFF") return;
        const sm=t2m(ds.start),em_=t2m(ds.end);
        const em=em_<=sm?em_+1440:em_;
        if (sm<=is&&is<em) planned++;
      });

      // For today: active = real logged-in only (for metric card)
      // For future: active = planned
      const active=isViewingToday?real:planned;
      const compReal=req>0?Math.round(real/req*1000)/10:null;
      const compPlan=req>0?Math.round(planned/req*1000)/10:null;
      const comp=isViewingToday?compReal:compPlan;
      return {interval,required:req,active,real,planned,compliance:comp,compReal,compPlan};
    });
  },[isViewingToday,activeSessions,advisors,weekly,selectedDay,reqForDay]);

  // ── Smart suggestions for non-today days ─────────────────────────────────────
  const smartSuggestions=useMemo(()=>{
    if (isViewingToday) return null;
    const underIdx=mixedCompliance
      .map((d,i)=>({...d,idx:i}))
      .filter(d=>d.compliance!=null&&d.compliance<100&&d.required>0);
    if (!underIdx.length) return null;

    // Find advisors who work this day
    const workingAdvs=advisors.filter(u=>{
      const ws=weekly[String(u.dni)]||{};
      const ds=ws[selectedDay];
      return ds&&ds!=="OFF";
    });

    // For each under-staffed interval, find advisors who could shift schedule
    // A shift is valid if: same total hours, new start covers the gap, doesn't create new under-coverage
    const suggestions=[];
    const underIntervals=underIdx.map(d=>d.idx); // list of interval indexes under 100%

    workingAdvs.forEach(u=>{
      const ws=weekly[String(u.dni)]||{};
      const ds=ws[selectedDay];
      const sm=t2m(ds.start),em_=t2m(ds.end);
      const em=em_<=sm?em_+1440:em_;
      const dur=em-sm; // keep same duration

      // Check if shifting start by ±1h or ±2h (in 30min steps) would cover a gap
      for (const shift of [-120,-90,-60,-30,30,60,90,120]) {
        const newSm=(sm+shift+1440)%1440;
        const newEm=(em+shift+1440)%1440;
        // Check if newSm covers any under-staffed interval that current schedule misses
        let coversNew=false;
        for (const ui of underIntervals) {
          const is=ui*30;
          const curCovers=sm<=is&&is<em||(em<sm&&(is>=sm||is<em));
          const newCovers=newSm<=is&&is<(newSm+dur)||(newSm+dur>1440&&(is>=newSm||is<(newSm+dur)%1440));
          if (!curCovers&&newCovers) { coversNew=true; break; }
        }
        if (coversNew) {
          const newStart=m2t(newSm);
          const newEnd=m2t((newSm+dur)%1440);
          suggestions.push({
            type:"shift",
            advisor:u.name,
            dni:u.dni,
            current:`${ds.start}–${ds.end}`,
            proposed:`${newStart}–${newEnd}`,
            shift:shift>0?`+${shift/60}h`:`${shift/60}h`,
            lunchMins:Math.floor(dur/60)*5,
          });
          break; // one suggestion per advisor max
        }
      }
    });

    // Dedupe and limit
    const seen=new Set();
    const deduped=suggestions.filter(s=>{
      const key=`${s.dni}-${s.proposed}`;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).slice(0,10);

    return {under:underIdx, shifts:deduped};
  },[isViewingToday,mixedCompliance,advisors,weekly,selectedDay]);

  const activeCompliance = mixedCompliance;

  // Export helper
  const exportToExcel = useCallback((rows, filename) => {
    if (!window.XLSX) { alert("Recargá la página para habilitar la exportación"); return; }
    const ws = window.XLSX.utils.json_to_sheet(rows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Breaks");
    const cols = Object.keys(rows[0]||{}).map(k=>({
      wch: Math.max(k.length, ...rows.map(r=>String(r[k]||"").length)) + 2
    }));
    ws["!cols"] = cols;
    window.XLSX.writeFile(wb, filename);
  }, []);

  // Sort hooks — placed after all source arrays are defined
  const {sorted:sortedSessions, thProps:SThSession, icon:iconSession} = useSort(activeSessions,"name");
  const {sorted:sortedAdvisors, thProps:SThAdvisor, icon:iconAdvisor} = useSort(advisors,"name");
  const {sorted:sortedBreaks,   thProps:SThBreak,   icon:iconBreak}   = useSort(activeSessions,"breakStart");
  const {sorted:sortedPlanned,  thProps:SThPlanned,  icon:iconPlanned}  = useSort(plannedBreaks,"break_start");

  const below100=useMemo(()=>activeCompliance.filter(d=>d.compliance!=null&&d.compliance<100&&d.required>0),[activeCompliance]);
  const above110=useMemo(()=>activeCompliance
    .filter(d=>d.compliance!=null&&d.compliance>110&&d.required>0)
    .map(d=>{
      // Claro pays over up to 110% — everything above that penalizes
      // Safe to disconnect = active - ceil(required * 1.1)
      // But never go below required (100%)
      const maxAllowed=Math.ceil(d.required*1.1);
      const safeDisc=Math.max(0, d.active - maxAllowed);
      return {...d, safeDisc, maxAllowed};
    })
    .filter(d=>d.safeDisc>0)
  ,[activeCompliance]);
  const avgComp=useMemo(()=>{
    const nowM=isViewingToday?nowMins():null;
    const v=activeCompliance.filter(d=>{
      if (d.compliance==null||d.required<=0) return false;
      if (isViewingToday&&nowM!==null) {
        // Only include intervals that have already closed (start <= now)
        return t2m(d.interval)<=nowM;
      }
      return true;
    });
    return v.length?Math.round(v.reduce((s,d)=>s+d.compliance,0)/v.length*10)/10:null;
  },[activeCompliance,isViewingToday]);
  const chartData=useMemo(()=>activeCompliance.filter(d=>d.required>0||d.active>0),[activeCompliance]);

    const addAdvisor=useCallback(async ()=>{
    const {name,dni,password,email,supervisor,startTime,endTime}=newAdv;
    if (!name.trim()||!dni.trim()||!password.trim()||!startTime||!endTime) { showToast("Completá todos los campos","error"); return; }
    try {
      await usersAPI.create({name:name.trim(),dni:dni.trim(),password,email:email.trim(),supervisorName:supervisor?.trim(),role:"advisor"});
      setNewAdv({name:"",dni:"",password:"",email:"",supervisor:"",startTime:"",endTime:""});
      await syncData(true);
      showToast(`${name} agregado`);
    } catch(err) {
      showToast(err?.error||"Error al agregar asesor","error");
    }
  },[newAdv,syncData,showToast]);

  const updateAdvisor=useCallback(async ()=>{
    if (!editAdv) return;
    try {
      await usersAPI.update(editAdv.id, {
        name:editAdv.name, email:editAdv.email,
        supervisorName:editAdv.supervisor, password:editAdv.password||undefined,
      });
      setEditAdv(null);
      await syncData(true);
      showToast("Asesor actualizado");
    } catch(err) {
      showToast(err?.error||"Error al actualizar","error");
    }
  },[editAdv,syncData,showToast]);

  const deleteAdvisor=useCallback(async id=>{
    try {
      await usersAPI.remove(id);
      await syncData(true);
      showToast("Asesor eliminado");
    } catch(err) {
      showToast(err?.error||"Error al eliminar","error");
    }
  },[syncData,showToast]);

  const reassignBreak=useCallback(async sessionId=>{
    try {
      const brk = await breaksAPI.assign(sessionId);
      await syncData(false);
      showToast(`Break reasignado: ${brk.break_start?.slice(0,5)} — ${brk.break_end?.slice(0,5)}`);
    } catch(err) {
      showToast(err?.error||"No se pudo reasignar el break","error");
    }
  },[syncData,showToast]);

  const endSession=useCallback(async sessionId=>{
    try {
      const leaving=sessions.find(s=>s.id===sessionId);
      const res=await sessionsAPI.end(sessionId);
      const changed=res?.changed||[];
      if (changed.length>0 && leaving) {
        const pending=ls.g("bsched_pending_alerts")||[];
        pending.push({id:`ral_${Date.now()}`,type:"reassignment",timestamp:new Date().toISOString(),
          leaving:leaving.name,
          changed:changed.map(c=>({name:sessions.find(s=>s.userId===c.userId)?.name||"Asesor",breakStart:c.breakStart,breakEnd:c.breakEnd}))});
        ls.s("bsched_pending_alerts",pending);
        setPendingAlerts(pending);
      }
      await syncData(false);
      showToast(changed.length>0?`Sesión finalizada. ${changed.length} break(s) reasignados.`:"Sesión finalizada.",changed.length>0?"warning":"success");
    } catch(err) {
      showToast(err?.error||"No se pudo finalizar la sesión","error");
    }
  },[sessions,syncData,showToast]);

  const handleClaroUpload=useCallback(async e=>{
    const file=e.target.files[0]; if (!file||!xlsxReady) return;
    try {
      const buf=await file.arrayBuffer();
      const wb=window.XLSX.read(buf);
      const rows=window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1});
      // Detecta las columnas por encabezado ("Día", "H0000"…"H2330"); si no, usa el formato viejo
      const {required:result,errors}=parseRequiredRows(rows);
      const dias=Object.keys(result);
      if (errors.length||!dias.length) {
        showToast(errors.length?`No se cargó el requerido: ${resumirErrores(errors)}`
          :`No se encontraron días en la hoja "${wb.SheetNames[0]}". Se espera una columna "Día" y columnas H0000…H2330.`,"error");
        e.target.value="";
        return;
      }
      try {
        await schedulesAPI.requiredBulk(result);
        showToast(`Requerido Claro guardado (${dias.length} días)`);
      } catch(apiErr) {
        showToast(apiErr?.error||"No se pudo guardar el requerido en el servidor","error");
      }
      syncData(true);
    } catch { showToast("Error al leer el archivo","error"); }
    e.target.value="";
  },[xlsxReady,syncData,showToast]);

  const handleJornadasUpload=useCallback(async e=>{
    const file=e.target.files[0]; if (!file||!xlsxReady) return;
    try {
      const buf=await file.arrayBuffer();
      const wb=window.XLSX.read(buf,{type:"array",cellText:true,cellDates:false});

      // Formato nómina: una hoja con un asesor por fila y los días como columnas
      const hojaNomina=wb.SheetNames.find(sn=>
        isNominaSheet(window.XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,raw:false,defval:""})));
      if (hojaNomina) {
        const rows=window.XLSX.utils.sheet_to_json(wb.Sheets[hojaNomina],{header:1,raw:false,defval:""});
        const {advisors,schedules,errors}=parseNominaRows(rows);
        if (errors.length||!advisors.length) {
          showToast(errors.length?`No se cargó la nómina: ${resumirErrores(errors)}`
            :`La hoja "${hojaNomina}" no tiene asesores`,"error");
          e.target.value="";
          return;
        }
        try {
          await usersAPI.bulk(advisors);
          await schedulesAPI.weeklyBulkByDni(schedules);
        } catch(apiErr) {
          showToast(apiErr?.error||"No se pudo guardar la nómina en el servidor","error");
          e.target.value="";
          return;
        }
        await syncData(true);
        const offCount=schedules.filter(s=>s.isOff).length;
        showToast(`Nómina cargada: ${advisors.length} asesores · ${offCount} francos detectados`);
        e.target.value="";
        return;
      }

      // Robust day key mapping — strip ALL diacritics + lowercase for matching
      const norm = s => s.trim().toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
        .replace(/[^a-z]/g,"");

      const DAY_CANONICAL = {
        lunes:"lunes", martes:"martes", miercoles:"miércoles",
        jueves:"jueves", viernes:"viernes", sabado:"sábado", domingo:"domingo",
      };

      // Also accept English names just in case
      const DAY_EN = {
        monday:"lunes",tuesday:"martes",wednesday:"miércoles",
        thursday:"jueves",friday:"viernes",saturday:"sábado",sunday:"domingo",
      };

      const resolveSheetDay = name => {
        const n = norm(name);
        return DAY_CANONICAL[n] || DAY_EN[n] || null;
      };

      const parseTime=v=>{
        if (v===null||v===undefined||v==="") return null;
        const str=String(v).trim();
        if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
          const parts=str.split(":");
          return `${String(parseInt(parts[0])).padStart(2,"0")}:${parts[1]}`;
        }
        const num=parseFloat(str);
        if (!isNaN(num)&&num>=0&&num<1) return m2t(Math.round(num*1440));
        if (!isNaN(num)&&num>=0&&num<24) return `${String(Math.floor(num)).padStart(2,"0")}:00`;
        return null;
      };

      // Merge advisors across all sheets — legajo is the key
      const advByLeg={};
      // Weekly schedule per legajo: { lunes:{start,end}|"OFF", martes:..., ... }
      const weeklyByLeg={};

      const allDayNames=["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];

      for (const sheetName of wb.SheetNames) {
        const dayKey=resolveSheetDay(sheetName);
        if (!dayKey) continue; // skip LEEME or unknown sheets

        const rows=window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,raw:false,defval:""});
        for (let i=1;i<rows.length;i++) {
          const row=rows[i]; if (!row||!row[0]) continue;
          const name=String(row[0]).trim(); if (!name) continue;
          const s=parseTime(row[1]);
          const en=parseTime(row[2]);
          const dniV=String(row[3]||`auto_${Date.now()}_${i}`).trim();
          const password=String(row[4]||"").trim(); // vacío: el servidor usa DEFAULT_ADVISOR_PASSWORD
          const email=String(row[5]||"").trim();
          const supervisor=String(row[6]||"").trim();

          // Build/update advisor record
          if (!advByLeg[dniV]) {
            advByLeg[dniV]={
              id:`adv_${Date.now()}_${dniV}`,
              name,dni:dniV,password,email,supervisor,role:"advisor",
              startTime:s||"",endTime:en||"",lunchMins:s&&en?lunchFor(s,en):0,
            };
          } else {
            // Update email/supervisor if provided
            if (email) advByLeg[dniV].email=email;
            if (supervisor) advByLeg[dniV].supervisor=supervisor;
          }

          // Store weekly schedule
          if (!weeklyByLeg[dniV]) weeklyByLeg[dniV]={};
          if (s&&en) {
            weeklyByLeg[dniV][dayKey]={start:s,end:en};
            // Use first found schedule as default startTime/endTime on the user record
            if (!advByLeg[dniV].startTime) { advByLeg[dniV].startTime=s; advByLeg[dniV].endTime=en; advByLeg[dniV].lunchMins=lunchFor(s,en); }
          } else {
            weeklyByLeg[dniV][dayKey]="OFF";
          }
        }
      }

      // For advisors only loaded in one sheet, mark other days as unknown (null)
      // We keep it sparse — missing key = not loaded for that day

      // Mark OFF: for every day-sheet that was loaded, advisors NOT seen = franco
      const loadedDays=wb.SheetNames.map(s=>resolveSheetDay(s)).filter(Boolean);
      const seenByDay={}; // dayKey → Set of legajos seen in that sheet
      // We need to rebuild seenByDay — track which legs appeared per day
      // (already done via weeklyByLeg — if weeklyByLeg[leg][day] exists it was seen)
      // So: for each loadedDay, for each advisor, if no entry → OFF
      Object.keys(advByLeg).forEach(leg=>{
        loadedDays.forEach(day=>{
          if (!weeklyByLeg[leg]) weeklyByLeg[leg]={};
          if (!(day in weeklyByLeg[leg])) {
            weeklyByLeg[leg][day]="OFF";
          }
        });
      });

      const newAdvs=Object.values(advByLeg);
      // Sin asesores no tiene sentido llamar a la API: explicar qué formato se esperaba
      if (!newAdvs.length) {
        showToast(loadedDays.length
          ?"Las hojas de días no tienen asesores (se espera el nombre en la columna A)"
          :`No se reconoció el formato. Hojas del archivo: ${wb.SheetNames.join(", ")}. Se espera una hoja por día (LUNES…DOMINGO) o una nómina con columnas DOCUMENTO y LUNES…DOMINGO.`,"error");
        e.target.value="";
        return;
      }
      // Save to API
      try {
        await usersAPI.bulk(newAdvs.map(u=>({
          dni:u.dni, name:u.name, password:u.password, email:u.email,
          supervisorName:u.supervisor,
        })));
        // Build and save weekly schedules using DNI (IDs not available at this point)
        const schedules=[];
        Object.entries(weeklyByLeg).forEach(([dniKey, days])=>{
          Object.entries(days).forEach(([dayName, sched])=>{
            schedules.push({dni:dniKey, dayName, isOff:sched==="OFF",
              startTime:sched!=="OFF"?sched.start:null, endTime:sched!=="OFF"?sched.end:null});
          });
        });
        if (schedules.length) await schedulesAPI.weeklyBulkByDni(schedules);
      } catch(apiErr) {
        showToast(apiErr?.error||"No se pudieron guardar las jornadas en el servidor","error");
        e.target.value="";
        return;
      }
      await syncData(true);

      const offCount=Object.values(weeklyByLeg).reduce((acc,w)=>
        acc+Object.values(w).filter(v=>v==="OFF").length,0);
      showToast(`${newAdvs.length} asesores · ${loadedDays.length} días leídos · ${offCount} francos detectados`);
    } catch(err) { console.error(err); showToast("Error al leer el archivo: "+err.message,"error"); }
    e.target.value="";
  },[xlsxReady,syncData,showToast]);

  const handleLogueoUpload=useCallback(async e=>{
    const file=e.target.files[0]; if (!file||!xlsxReady) return;
    try {
      const buf=await file.arrayBuffer();
      const wb=window.XLSX.read(buf);
      const rows=window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1});
      const allUsers=users;
      const advisorMap={};
      allUsers.filter(u=>u.role==="advisor").forEach(u=>{ advisorMap[String(u.dni)]=u; advisorMap[String(u.id)]=u; });

      // Parse time string "H:MM" or "HH:MM" → minutes
      const parseT=t=>{
        if (!t&&t!==0) return null;
        const s=String(t).trim();
        const parts=s.split(":");
        if (parts.length<2) return null;
        return parseInt(parts[0])*60+parseInt(parts[1]);
      };

      // Group sessions by agent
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

      // Analyze each agent
      const alerts=[];
      const summary=[];
      const TOLERANCE=0; // minutes

      Object.entries(byAgent).forEach(([agentId,data])=>{
        let {sessions,user}=data;
        if (!sessions.length) return;
        // Sort sessions by login time
        sessions.sort((a,b)=>a.loginM-b.loginM);
        const firstLogin=sessions[0].loginM;
        const lastLogout=sessions[sessions.length-1].logoutM;
        const totalWorked=sessions.reduce((s,x)=>s+x.durMins,0);
        const multiSessions=sessions.length>1;

        // Planned schedule — app schedule takes precedence
        let plannedStart=null,plannedEnd=null,plannedMins=null;
        if (user) {
          const ds=(weekly[String(user.dni)]||{})[todayES()];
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
          // Late login
          if (firstLogin>plannedStart+TOLERANCE) {
            const diff=firstLogin-plannedStart;
            row.alerts.push({type:"late_login",msg:`Ingresó ${diff} min tarde (${user.startTime} → real ${Math.floor(firstLogin/60).toString().padStart(2,"0")}:${(firstLogin%60).toString().padStart(2,"0")})`,severity:"warning"});
          }
          // Early logout
          const adjustedLogout=lastLogout<plannedStart?lastLogout+1440:lastLogout;
          if (adjustedLogout<plannedEnd-TOLERANCE) {
            const diff=plannedEnd-adjustedLogout;
            row.alerts.push({type:"early_logout",msg:`Se deslogueó ${diff} min antes (salida plan. ${user.endTime} → real ${Math.floor(lastLogout/60).toString().padStart(2,"0")}:${(lastLogout%60).toString().padStart(2,"0")})`,severity:"danger"});
          }
          // Short hours
          if (plannedMins>0&&totalWorked<plannedMins-TOLERANCE) {
            const diff=plannedMins-totalWorked;
            const h=Math.floor(diff/60),m=diff%60;
            row.alerts.push({type:"short_hours",msg:`Trabajó ${Math.floor(totalWorked/60)}h${totalWorked%60}m de ${Math.floor(plannedMins/60)}h${plannedMins%60}m planificadas (faltan ${h>0?h+"h":""}${m>0?m+"m":""})`,severity:"danger"});
          }
        }
        // Multiple reconnections (>2 sessions could indicate issues)
        if (sessions.length>=3) {
          row.alerts.push({type:"reconnections",msg:`${sessions.length} sesiones en el día — posibles reconexiones o caídas`,severity:"warning"});
        }
        // Very short sessions (< 5 min, likely drops)
        const shortDrops=sessions.filter(s=>s.durMins<5&&s.durMins>0);
        if (shortDrops.length>0) {
          row.alerts.push({type:"drops",msg:`${shortDrops.length} sesión(es) menor a 5 min — posibles caídas de sistema`,severity:"info"});
        }

        summary.push(row);
        if (row.alerts.length>0) alerts.push(row);
      });

      summary.sort((a,b)=>b.alerts.length-a.alerts.length);
      setCmsData({summary,alerts,total:Object.keys(byAgent).length,date:rows[1]?.[6]||"desconocida"});
      showToast(`Análisis cargado: ${Object.keys(byAgent).length} agentes, ${alerts.length} con alertas`);
    } catch(err) { console.error(err); showToast("Error al leer el archivo","error"); }
    e.target.value="";
  },[xlsxReady,users,weekly,showToast]);

  const loadPendingAlerts=useCallback(()=>{
    setPendingAlerts(ls.g("bsched_pending_alerts")||[]);
  },[]);

  useEffect(()=>{ loadPendingAlerts(); },[loadPendingAlerts]);

  const sendGmailAlert=useCallback(async(subject,body,toEmails)=>{
    // Abre el cliente de correo del supervisor con el borrador listo (sin servicios externos)
    window.open(`mailto:${toEmails.join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
    showToast("Se abrió tu cliente de correo con el borrador");
    return true;
  },[showToast]);

  const sendComplianceAlert=useCallback(async()=>{
    const emails=config.alertEmails||[];
    if (!emails.length) { showToast("Configurá al menos un email","error"); return; }
    const subj=`⚠️ Alerta Cumplimiento ${selectedDay} — ${below100.length} intervalo${below100.length>1?"s":""}`;
    const body=`ALERTA DE CUMPLIMIENTO — ${selectedDay.toUpperCase()}

Intervalos en riesgo (${below100.length}):
${below100.map(d=>`  ${d.interval}: ${d.active}/${d.required} asesores (${d.compliance}%)`).join("\\n")}

Sesiones activas: ${activeSessions.length}
Cumplimiento promedio: ${avgComp}%

Enviado desde Break Scheduler · VN Global`;
    await sendGmailAlert(subj,body,emails);
  },[below100,selectedDay,activeSessions,avgComp,config,sendGmailAlert,showToast]);

  const sendReassignmentAlert=useCallback(async(alert)=>{
    const emails=config.alertEmails||[];
    if (!emails.length) { showToast("Configurá al menos un email","error"); return; }
    const subj=`🔄 Breaks reasignados — Retiro anticipado de ${alert.leaving}`;
    const time=new Date(alert.timestamp).toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"});
    const body=`REASIGNACIÓN AUTOMÁTICA DE BREAKS

Fecha/hora: ${time}
Retiro anticipado: ${alert.leaving}

Asesores con break reasignado (${alert.changed.length}):
${alert.changed.map(c=>`  • ${c.name}: ${c.breakStart} → ${c.breakEnd}`).join("\\n")}

Enviado desde Break Scheduler · VN Global`;
    const ok=await sendGmailAlert(subj,body,emails);
    if (ok) {
      const remaining=(ls.g("bsched_pending_alerts")||[]).filter(a=>a.id!==alert.id);
      ls.s("bsched_pending_alerts",remaining);
      loadPendingAlerts();
    }
  },[config,sendGmailAlert,loadPendingAlerts,showToast]);

  const dismissAlert=useCallback(id=>{
    const remaining=(ls.g("bsched_pending_alerts")||[]).filter(a=>a.id!==id);
    ls.s("bsched_pending_alerts",remaining);
    loadPendingAlerts();
  },[loadPendingAlerts]);

  const addEmail=()=>{ if (!emailInput.trim()||!emailInput.includes("@")) return; const c=ls.g(SK.C)||{alertEmails:[]}; c.alertEmails=[...new Set([...(c.alertEmails||[]),emailInput.trim()])]; ls.s(SK.C,c); setEmailInput(""); syncData(); };
  const removeEmail=email=>{ const c=ls.g(SK.C)||{alertEmails:[]}; c.alertEmails=(c.alertEmails||[]).filter(e=>e!==email); ls.s(SK.C,c); syncData(); };

  const DLIST=["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];
  const tb=t=>({
    padding:"10px 16px",border:"none",borderBottom:tab===t?`2px solid ${C.yellow}`:"2px solid transparent",
    background:"transparent",color:tab===t?C.gray900:C.textSec,cursor:"pointer",fontSize:13,
    fontWeight:tab===t?600:400,whiteSpace:"nowrap",transition:"all .15s"
  });

  const CTooltip=({active,payload})=>{
    if (!active||!payload?.length) return null;
    const d=payload[0]?.payload;
    const c=d?.compliance;
    const cr=d?.compReal;
    const cp=d?.compPlan;
    return (
      <div style={{background:C.white,border:`1px solid ${C.border}`,borderRadius:8,padding:"10px 14px",fontSize:12,boxShadow:"0 4px 12px rgba(0,0,0,0.1)"}}>
        <div style={{fontWeight:600,marginBottom:6,color:C.gray900}}>{d?.interval}</div>
        <div style={{color:C.textSec,marginBottom:4}}>Requeridos: {d?.required}</div>
        {isViewingToday&&Object.keys(weekly).length>0?(
          <>
            <div style={{display:"flex",justifyContent:"space-between",gap:16,marginBottom:2}}>
              <span style={{color:C.textSec}}>Logueados: {d?.real}</span>
              {cr!=null&&<span style={{fontWeight:600,color:cr<100?C.danger:cr>110?C.warning:C.success}}>{cr}%</span>}
            </div>
            <div style={{display:"flex",justifyContent:"space-between",gap:16}}>
              <span style={{color:C.textTer}}>Planificados: {d?.planned}</span>
              {cp!=null&&<span style={{color:C.textTer}}>{cp}%</span>}
            </div>
          </>
        ):(
          <>
            <div style={{color:C.textSec,marginBottom:2}}>Activos: {d?.active}</div>
            {c!=null&&<div style={{fontWeight:600,color:c<100?C.danger:c>110?C.warning:C.success}}>Cumplimiento: {c}%</div>}
          </>
        )}
      </div>
    );
  };

  const advFields=[
    {k:"name",l:"Nombre completo",ph:"Juan Pérez"},
    {k:"dni",l:"Legajo / DNI",ph:"12345678"},
    {k:"password",l:"Contraseña",ph:"contraseña"},
    {k:"email",l:"Email",ph:"juan@empresa.com",type:"email"},
    {k:"supervisor",l:"Supervisor a cargo",ph:"Nombre del supervisor"},
    {k:"startTime",l:"Entrada",type:"time"},
    {k:"endTime",l:"Salida",type:"time"},
  ];

  return (
    <div style={{fontFamily:"system-ui,sans-serif",color:C.text,minHeight:"100vh",background:C.bgSecondary}}>
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}

      {/* Header */}
      <div style={{background:C.gray900,color:C.white,display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",padding:"0.75rem 1.25rem"}}>
        <img src={CLARO_LOGO} alt="Claro" style={{height:32,borderRadius:4}}/>
        <div style={{width:1,height:24,background:"rgba(255,255,255,0.2)"}}/>
        <img src={VN_LOGO} alt="VN Global" style={{height:26,background:"#fff",borderRadius:4,padding:2}}/>
        <div style={{width:1,height:24,background:"rgba(255,255,255,0.2)"}}/>
        <span style={{fontSize:13,fontWeight:600,color:C.yellow}}>Break Scheduler</span>
        <span style={{...badgeStyle("yellow"),marginLeft:4}}>Supervisor</span>
        {activeSessions.length>0&&<span style={badgeStyle("success")}>{activeSessions.length} activos</span>}
        {below100.length>0&&<span style={badgeStyle("danger")}>{below100.length} en riesgo</span>}
        <div style={{flex:1}}/>
        <span style={{fontSize:12,color:"rgba(255,255,255,0.6)"}}>{new Date().toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"})} · {auth.user.name}</span>
        <button onClick={syncData} style={{...btn(),background:"rgba(255,255,255,0.1)",color:C.white,border:"1px solid rgba(255,255,255,0.2)",fontSize:12}}>↻</button>
        <button onClick={onLogout} style={{...btn(),background:"rgba(255,255,255,0.1)",color:C.white,border:"1px solid rgba(255,255,255,0.2)",fontSize:12}}>Cerrar sesión</button>
      </div>

      {/* Tabs */}
      <div style={{background:C.white,borderBottom:`1px solid ${C.border}`,display:"flex",padding:"0 1rem",overflowX:"auto"}}>
        {[["dashboard","Dashboard"],["sesiones",`Sesiones (${activeSessions.length})`],["asesores",`Asesores (${advisors.length})`],["breaks","Breaks"],["alertas","Alertas"],["cms","Análisis CMS"],["config","Configuración"]].map(([t,l])=>(
          <button key={t} onClick={()=>setTab(t)} style={tb(t)}>{l}</button>
        ))}
      </div>

      <div style={{padding:"1.25rem"}}>

        {/* DASHBOARD */}
        {tab==="dashboard"&&(
          <div>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:"1rem",flexWrap:"wrap"}}>
              <span style={{fontSize:12,color:C.textSec,fontWeight:500}}>Día:</span>
              {DLIST.map(d=>{
                // Count scheduled advisors for this day
                const dayCount=Object.values(weekly).filter(w=>w[d]&&w[d]!=="OFF").length;
                const isToday=d===todayES();
                return (
                  <button key={d} onClick={()=>setSelectedDay(d)} style={{...btn(selectedDay===d?"yellow":""),padding:"4px 12px",fontSize:12,position:"relative"}}>
                    {d.charAt(0).toUpperCase()+d.slice(1)}
                    {dayCount>0&&<span style={{fontSize:9,marginLeft:4,color:selectedDay===d?C.gray700:C.textTer}}>({dayCount})</span>}
                    {isToday&&<span style={{fontSize:9,marginLeft:2,color:C.yellow}}>●</span>}
                  </button>
                );
              })}
              <div style={{marginLeft:"auto",display:"flex",alignItems:"center",gap:8}}>
                {Object.keys(weekly).length>0&&!isViewingToday&&(
                  <span style={{fontSize:11,color:C.textTer,background:C.yellowLight,padding:"3px 8px",borderRadius:4,border:`1px solid ${C.yellowBorder}`}}>
                    📅 Vista planificada
                  </span>
                )}
              </div>
            </div>
            {!isViewingToday&&Object.keys(weekly).length>0&&(
              <div style={{background:C.yellowLight,border:`1px solid ${C.yellowBorder}`,borderRadius:8,padding:"8px 12px",marginBottom:"1rem",fontSize:12,color:C.gray700}}>
                {!isViewingToday
                  ? <>📊 <strong>Vista de planificación</strong> — mostrando cobertura esperada para <strong>{selectedDay}</strong> según jornadas cargadas ({Object.values(weekly).filter(w=>w[selectedDay]&&w[selectedDay]!=="OFF").length} asesores programados · {Object.values(weekly).filter(w=>w[selectedDay]==="OFF").length} francos). Las sesiones activas son de hoy ({todayES()}) y no aplican para este día.</>
                  : null
                }
              </div>
            )}
            <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:12,marginBottom:"1.5rem"}}>
              {[
                {l:isViewingToday?"Logueados ahora":"Programados",v:isViewingToday?activeSessions.length:Object.values(weekly).filter(w=>w[selectedDay]&&w[selectedDay]!=="OFF").length,c:null},
                {l:"Cumplimiento promedio",v:avgComp!=null?`${avgComp}%`:"—",c:avgComp==null?null:avgComp<100?"danger":avgComp>110?"warning":"success"},
                {l:"Bajo 100%",v:below100.length,c:below100.length>0?"danger":"success"},
                {l:"Sobre 110%",v:above110.length,c:above110.length>0?"warning":"success"},
              ].map(({l,v,c})=>(
                <div key={l} style={metric}>
                  <div style={{fontSize:11,color:C.textSec,marginBottom:6,fontWeight:500}}>{l}</div>
                  <div style={{fontSize:26,fontWeight:700,color:c?{danger:C.danger,warning:C.warning,success:C.success}[c]:C.gray900}}>{v}</div>
                </div>
              ))}
            </div>
            <div style={{...card,marginBottom:"1.5rem"}}>
              <div style={{fontSize:14,fontWeight:600,marginBottom:"1rem",color:C.gray900}}>Curva de cumplimiento — {selectedDay}</div>
              {chartData.length===0?(
                <div style={{textAlign:"center",color:C.textTer,padding:"3rem 0",fontSize:13}}>Cargá el requerido de Claro en Configuración para ver la curva</div>
              ):(
                <>
                  {isViewingToday&&Object.keys(weekly).length>0&&(
                    <div style={{display:"flex",gap:20,marginBottom:8,fontSize:11,color:C.textSec}}>
                      <span style={{display:"flex",alignItems:"center",gap:6}}>
                        <svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke={C.yellowDark} strokeWidth="2.5" strokeLinecap="round"/></svg>
                        Logueados ahora
                      </span>
                      <span style={{display:"flex",alignItems:"center",gap:6}}>
                        <svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke={C.gray300} strokeWidth="2" strokeDasharray="4 3" strokeLinecap="round"/></svg>
                        Planificados
                      </span>
                    </div>
                  )}
                  <ResponsiveContainer width="100%" height={280}>
                    <AreaChart data={chartData} margin={{top:8,right:16,left:0,bottom:0}}>
                      <defs>
                        <linearGradient id="gradReal" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={C.yellow} stopOpacity={0.35}/>
                          <stop offset="100%" stopColor={C.yellow} stopOpacity={0}/>
                        </linearGradient>
                        <linearGradient id="gradPlan" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={C.gray500} stopOpacity={isViewingToday&&Object.keys(weekly).length>0?0.12:0}/>
                          <stop offset="100%" stopColor={C.gray500} stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="2 4" stroke={C.border}/>
                      <XAxis dataKey="interval" tick={{fontSize:10,fill:C.textSec}} interval={5}/>
                      <YAxis tick={{fontSize:10,fill:C.textSec}} tickFormatter={v=>`${v}%`} domain={[0,"auto"]}/>
                      <Tooltip content={<CTooltip/>}/>
                      <ReferenceLine y={100} stroke={C.success} strokeDasharray="4 3" strokeWidth={1.5} label={{value:"100%",fill:C.success,fontSize:10,position:"insideTopRight"}}/>
                      <ReferenceLine y={110} stroke={C.warning} strokeDasharray="4 3" strokeWidth={1.5} label={{value:"110%",fill:C.warning,fontSize:10,position:"insideTopRight"}}/>
                      <Area
                        type="monotone"
                        dataKey="compPlan"
                        stroke={isViewingToday&&Object.keys(weekly).length>0?C.gray300:"transparent"}
                        fill="url(#gradPlan)"
                        strokeWidth={1.5}
                        strokeDasharray="4 3"
                        dot={false}
                        name="Planificado"
                      />
                      <Area
                        type="monotone"
                        dataKey={isViewingToday?"compReal":"compliance"}
                        stroke={C.yellowDark}
                        fill="url(#gradReal)"
                        strokeWidth={2}
                        dot={false}
                        name="Logueados"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </>
              )}
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,color:C.danger,marginBottom:"0.75rem"}}>
                  {isViewingToday?"Cupos extra sugeridos":"Intervalos con déficit"}
                </div>
                {below100.length===0
                  ?<div style={{fontSize:13,color:C.textTer}}>Sin intervalos en riesgo ✓</div>
                  :(
                  <div style={{maxHeight:220,overflowY:"auto"}}>
                    <table style={{width:"100%",borderCollapse:"collapse"}}>
                      <thead><tr>{["Intervalo","Activos","Req.","Extras","%"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
                      <tbody>{below100.map(d=>(
                        <tr key={d.interval}>
                          <td style={{...tD,fontWeight:600}}>{d.interval}</td>
                          <td style={{...tD,fontSize:12}}>{d.active}</td>
                          <td style={{...tD,fontSize:12}}>{d.required}</td>
                          <td style={{...tD,fontSize:12,color:C.danger,fontWeight:600}}>+{d.required-d.active}</td>
                          <td style={{...tD,fontSize:12,color:C.danger}}>{d.compliance}%</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>
              <div style={card}>
                <div style={{fontSize:13,fontWeight:600,color:C.warning,marginBottom:"0.75rem"}}>
                  {isViewingToday?"Desconexiones sugeridas":"Intervalos con exceso"}
                </div>
                {above110.length===0
                  ?<div style={{fontSize:13,color:C.textTer}}>Sin exceso detectado ✓</div>
                  :(
                  <div style={{maxHeight:220,overflowY:"auto"}}>
                    <table style={{width:"100%",borderCollapse:"collapse"}}>
                      <thead><tr>{["Intervalo","Activos","Req.","Desc.","%"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
                      <tbody>{above110.map(d=>(
                        <tr key={d.interval}>
                          <td style={{...tD,fontWeight:600}}>{d.interval}</td>
                          <td style={{...tD,fontSize:12}}>{d.active}</td>
                          <td style={{...tD,fontSize:12}}>{d.required}</td>
                          <td style={{...tD,fontSize:12,color:C.warning,fontWeight:600}}>-{d.safeDisc}</td>
                          <td style={{...tD,fontSize:12,color:C.warning}}>{d.compliance}%</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Smart shift suggestions — only for future days with gaps */}
            {!isViewingToday&&smartSuggestions&&smartSuggestions.shifts.length>0&&(
              <div style={{...card,marginTop:16,borderLeft:`4px solid ${C.info}`}}>
                <div style={{fontSize:13,fontWeight:600,color:C.info,marginBottom:4}}>
                  💡 Sugerencias de cambio de jornada para {selectedDay}
                </div>
                <div style={{fontSize:12,color:C.textSec,marginBottom:"0.75rem"}}>
                  Estos asesores pueden desplazar su horario (misma cantidad de horas) para mejorar la cobertura en los intervalos en riesgo.
                </div>
                <div style={{overflowX:"auto"}}>
                  <table style={{width:"100%",borderCollapse:"collapse",minWidth:500}}>
                    <thead><tr>{["Asesor","Horario actual","Horario sugerido","Ajuste","Almuerzo"].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
                    <tbody>
                      {smartSuggestions.shifts.map((s,i)=>(
                        <tr key={i} style={{background:i%2===0?C.bgSecondary:"transparent"}}>
                          <td style={{...tD,fontWeight:600,fontSize:12}}>{s.advisor}</td>
                          <td style={{...tD,fontSize:12,color:C.textSec}}>{s.current}</td>
                          <td style={{...tD,fontSize:12,fontWeight:600,color:C.info}}>{s.proposed}</td>
                          <td style={{...tD,fontSize:12}}>
                            <span style={badgeStyle(s.shift.startsWith("-")?"warning":"info")}>
                              {s.shift.startsWith("-")?`Adelantar ${s.shift.replace("-","")} hs`:`Retrasar ${s.shift.replace("+","")} hs`}
                            </span>
                          </td>
                          <td style={{...tD,fontSize:12}}>{s.lunchMins} min</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{fontSize:11,color:C.textTer,marginTop:8}}>
                  * Sugerencias automáticas basadas en cobertura. Confirmar con el asesor antes de aplicar.
                </div>
              </div>
            )}
          </div>
        )}

        {/* SESIONES */}
        {tab==="sesiones"&&(
          <div>
            <div style={{marginBottom:"1rem"}}>
              <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Sesiones activas — {todayES()}</div>
              <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Refresco automático cada 10 segundos · Al finalizar una sesión los breaks se reasignan automáticamente</div>
            </div>
            <div style={card}>
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",minWidth:720}}>
                  <thead><tr>{["Asesor","Legajo","Jornada","Login","Break","Estado",""].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
                  <tbody>
                    {activeSessions.length===0?(
                      <tr><td colSpan={7} style={{...tD,textAlign:"center",color:C.textTer,padding:"2rem"}}>Sin sesiones activas en este momento</td></tr>
                    ):activeSessions.map(s=>{
                      const loginT=new Date(s.loginTime);
                      const minsLogged=Math.floor((Date.now()-loginT)/60000);
                      const breakEnd=s.breakStart?m2t(t2m(s.breakStart)+s.lunchMins):null;
                      const nm=nowMins();
                      const isOnBreak=s.breakStart&&t2m(s.breakStart)<=nm&&nm<t2m(s.breakStart)+s.lunchMins;
                      const minsLeft=!s.breakAssigned?Math.max(0,30-minsLogged):null;
                      return (
                        <tr key={s.id}>
                          <td style={{...tD,fontWeight:600}}>{s.name}</td>
                          <td style={{...tD,fontSize:12,color:C.textSec}}>{s.dni}</td>
                          <td style={{...tD,fontSize:12,color:C.textSec}}>{s.startTime}–{s.endTime}</td>
                          <td style={{...tD,fontSize:12}}>{loginT.toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"})} <span style={{color:C.textTer}}>({minsLogged}m)</span></td>
                          <td style={tD}>
                            {s.breakAssigned&&s.breakStart?(
                              <span style={{fontSize:12,fontWeight:500,color:isOnBreak?C.warning:C.gray900}}>{s.breakStart}–{breakEnd}</span>
                            ):(
                              <span style={{fontSize:12,color:C.textTer}}>{minsLeft!=null?`~${minsLeft}m para asignar`:"Pendiente"}</span>
                            )}
                          </td>
                          <td style={tD}><span style={badgeStyle(isOnBreak?"warning":s.breakAssigned?"success":"info")}>{isOnBreak?"En almuerzo":s.breakAssigned?"Activo":"Esperando break"}</span></td>
                          <td style={tD}>
                            <div style={{display:"flex",gap:6}}>
                              <button onClick={()=>reassignBreak(s.id)} style={{...btn(),fontSize:11}}>Reasignar</button>
                              <button onClick={()=>endSession(s.id)} style={{...btn("danger"),fontSize:11}}>Finalizar</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ASESORES */}
        {tab==="asesores"&&(
          <div>
            <div style={{...card,marginBottom:"1.5rem"}}>
              <div style={{fontSize:14,fontWeight:600,marginBottom:"1rem",color:C.gray900}}>{editAdv?"Editar asesor":"Nuevo asesor"}</div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:12,marginBottom:12}}>
                {advFields.map(({k,l,ph,type="text"})=>{
                  const val=editAdv?editAdv[k]:newAdv[k];
                  const set=editAdv?(v=>setEditAdv(p=>({...p,[k]:v}))):(v=>setNewAdv(p=>({...p,[k]:v})));
                  return (
                    <div key={k}>
                      <div style={{fontSize:12,color:C.textSec,marginBottom:4,fontWeight:500}}>{l}</div>
                      <input type={type} value={val||""} onChange={e=>set(e.target.value)} placeholder={ph} style={inp}/>
                    </div>
                  );
                })}
              </div>
              {((editAdv?.startTime&&editAdv?.endTime)||(newAdv.startTime&&newAdv.endTime))&&(
                <div style={{fontSize:12,color:C.textTer,marginBottom:12}}>
                  Almuerzo: {lunchFor(editAdv?.startTime||newAdv.startTime,editAdv?.endTime||newAdv.endTime)} min (5 min/hora trabajada)
                </div>
              )}
              <div style={{display:"flex",gap:8}}>
                {editAdv?(<><button onClick={updateAdvisor} style={btn("yellow")}>Guardar cambios</button><button onClick={()=>setEditAdv(null)} style={btn()}>Cancelar</button></>):(
                  <button onClick={addAdvisor} style={btn("yellow")}>Agregar asesor</button>
                )}
              </div>
            </div>
            <div style={card}>
              <div style={{fontSize:14,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>Asesores registrados ({advisors.length})</div>
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",minWidth:1100}}>
                  <thead><tr>{["Nombre","Legajo","Email","Supervisor","L","M","X","J","V","S","D","Hoy",""].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
                  <tbody>
                    {advisors.length===0?(
                      <tr><td colSpan={13} style={{...tD,textAlign:"center",color:C.textTer,padding:"2rem"}}>Sin asesores. Agregá manualmente o cargá desde Configuración.</td></tr>
                    ):advisors.map(u=>{
                      const activeNow=activeSessions.find(s=>s.userId===u.id);
                      return (
                        <tr key={u.id}>
                          <td style={{...tD,fontWeight:600}}>{u.name}</td>
                          <td style={{...tD,fontSize:12,color:C.textSec}}>{u.dni}</td>
                          <td style={{...tD,fontSize:12,color:C.textSec}}>{u.email||<span style={{color:C.textTer}}>—</span>}</td>
                          <td style={{...tD,fontSize:12,color:C.textSec}}>{u.supervisor||<span style={{color:C.textTer}}>—</span>}</td>
                          {["lunes","martes","miércoles","jueves","viernes","sábado","domingo"].map(day=>{
                            const ws=weekly[String(u.dni)]||{};
                            const ds=ws[day];
                            const isToday=day===todayES();
                            return (
                              <td key={day} style={{...tD,fontSize:10,padding:"6px 4px",textAlign:"center",background:isToday?"rgba(245,200,0,0.08)":undefined}}>
                                {!ds?<span style={{color:C.textTer}}>?</span>
                                  :ds==="OFF"?<span style={{color:C.textTer,fontSize:9}}>OFF</span>
                                  :<span style={{color:C.text}}>{ds.start.slice(0,5)}</span>}
                              </td>
                            );
                          })}
                          <td style={tD}><span style={badgeStyle(activeNow?"success":"info")}>{activeNow?"Logueado":"Offline"}</span></td>
                          <td style={tD}>
                            <div style={{display:"flex",gap:6}}>
                              <button onClick={()=>setEditAdv({...u})} style={{...btn(),fontSize:11}}>Editar</button>
                              <button onClick={()=>deleteAdvisor(u.id)} style={{...btn("danger"),fontSize:11}}>Eliminar</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* BREAKS */}
        {tab==="breaks"&&(
          <div>
            <div style={{display:"flex",gap:8,marginBottom:"1rem",borderBottom:`1px solid ${C.border}`,paddingBottom:8}}>
              {[["today","Hoy"],["planned","Planificación día siguiente"]].map(([t,l])=>(
                <button key={t} onClick={()=>{ setBTab(t); if(t==="planned") loadPlannedBreaks(plannedDate); }}
                  style={{padding:"6px 16px",borderRadius:6,border:"none",cursor:"pointer",fontSize:13,
                    fontWeight:bTab===t?600:400,background:bTab===t?C.yellow:"transparent",
                    color:bTab===t?C.gray900:C.textSec}}>
                  {l}
                </button>
              ))}
            </div>

            {/* ── TODAY tab ── */}
            {bTab==="today"&&(
              <div>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"1rem",flexWrap:"wrap",gap:8}}>
                  <div>
                    <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Gestión de breaks — {todayES()}</div>
                    <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Al finalizar una sesión anticipada los breaks pendientes se reasignan automáticamente.</div>
                  </div>
                  {sortedBreaks.length>0&&(
                    <button onClick={()=>exportToExcel(
                      sortedBreaks.map(s=>({
                        "Asesor":         s.name,
                        "Legajo":         s.dni,
                        "Entrada":        s.startTime,
                        "Salida":         s.endTime,
                        "Almuerzo (min)": s.lunchMins,
                        "Break inicio":   s.breakStart||"Pendiente",
                        "Break fin":      s.breakStart?m2t(t2m(s.breakStart)+s.lunchMins):"Pendiente",
                        "Estado":         s.breakAssigned?"Asignado":"Pendiente",
                      })),
                      `breaks_${todayES()}.xlsx`
                    )} style={{...btn("yellow"),fontSize:12}}>
                      📥 Exportar Excel
                    </button>
                  )}
                </div>
                <div style={card}>
                  <div style={{overflowX:"auto"}}>
                    <table style={{width:"100%",borderCollapse:"collapse",minWidth:640}}>
                      <thead><tr style={{background:C.bgSecondary}}>
                        <th {...SThBreak("name",tH)}>Asesor{iconBreak("name")}</th>
                        <th {...SThBreak("startTime",tH)}>Jornada{iconBreak("startTime")}</th>
                        <th {...SThBreak("lunchMins",tH)}>Almuerzo{iconBreak("lunchMins")}</th>
                        <th {...SThBreak("breakStart",tH)}>Inicio{iconBreak("breakStart")}</th>
                        <th style={tH}>Fin</th>
                        <th style={tH}>Impacto</th>
                        <th style={tH}></th>
                      </tr></thead>
                      <tbody>
                        {sortedBreaks.length===0?(
                          <tr><td colSpan={7} style={{...tD,textAlign:"center",color:C.textTer,padding:"2rem"}}>Sin sesiones activas hoy</td></tr>
                        ):sortedBreaks.map(s=>{
                          const breakEnd=s.breakStart?m2t(t2m(s.breakStart)+s.lunchMins):null;
                          let impacts=false;
                          if (s.breakStart&&required) {
                            const reqDay=required[s.day||todayES()]||{};
                            const bsm=t2m(s.breakStart),oa=buildActiveMap(activeSessions,s.userId);
                            for (const i of coveredIdxs(bsm,s.lunchMins)) { if ((reqDay[INTERVALS[i]]||0)>0&&oa[i]<(reqDay[INTERVALS[i]]||0)) { impacts=true; break; } }
                          }
                          return (
                            <tr key={s.id}>
                              <td style={{...tD,fontWeight:600}}>{s.name}</td>
                              <td style={{...tD,fontSize:12,color:C.textSec}}>{s.startTime}–{s.endTime}</td>
                              <td style={{...tD,fontSize:12}}>{s.lunchMins} min</td>
                              <td style={tD}>{s.breakStart||"—"}</td>
                              <td style={tD}>{breakEnd||"—"}</td>
                              <td style={tD}>{s.breakStart
                                ?<span style={badgeStyle(impacts?"danger":"success")}>{impacts?"Impacta":"Sin impacto"}</span>
                                :<span style={badgeStyle("warning")}>Pendiente</span>}
                              </td>
                              <td style={tD}><button onClick={()=>reassignBreak(s.id)} style={{...btn(),fontSize:11}}>Reasignar</button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ── PLANNED tab ── */}
            {bTab==="planned"&&(
              <div>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:"1rem",flexWrap:"wrap",gap:8}}>
                  <div>
                    <div style={{fontSize:15,fontWeight:600,color:C.gray900,marginBottom:4}}>Breaks planificados</div>
                    <div style={{fontSize:12,color:C.textSec}}>Calculados en base a las jornadas programadas y el requerido de Claro.</div>
                  </div>
                  <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
                    {sortedPlanned.length>0&&(
                      <button onClick={()=>exportToExcel(
                        sortedPlanned.map(b=>({
                          "Asesor":         b.name,
                          "Legajo":         b.dni,
                          "Entrada":        b.start_time?.slice(0,5),
                          "Salida":         b.end_time?.slice(0,5),
                          "Almuerzo (min)": b.lunch_mins,
                          "Break inicio":   b.break_start?.slice(0,5),
                          "Break fin":      b.break_end?.slice(0,5),
                          "Ajustado":       b.reassigned?"Sí":"No",
                        })),
                        `breaks_planificados_${plannedDate}.xlsx`
                      )} style={{...btn("yellow"),fontSize:12}}>
                        📥 Exportar Excel
                      </button>
                    )}
                    <input type="date" value={plannedDate}
                      onChange={e=>{ setPlannedDate(e.target.value); loadPlannedBreaks(e.target.value); }}
                      style={{padding:"6px 10px",borderRadius:6,border:`1px solid ${C.border}`,fontSize:13}}/>
                    <button onClick={()=>generatePlannedBreaks(plannedDate)} disabled={generatingPlanned}
                      style={{...btn(),background:C.yellow,color:C.gray900,fontWeight:600,opacity:generatingPlanned?0.6:1}}>
                      {generatingPlanned?"Generando...":"⚡ Generar / Regenerar"}
                    </button>
                  </div>
                </div>
                {loadingPlanned?(
                  <div style={{textAlign:"center",padding:"3rem",color:C.textTer}}>Cargando...</div>
                ):sortedPlanned.length===0?(
                  <div style={{...card,textAlign:"center",padding:"3rem",color:C.textTer}}>
                    <div style={{fontSize:32,marginBottom:8}}>📅</div>
                    <div style={{fontWeight:600,marginBottom:4}}>Sin breaks planificados</div>
                    <div style={{fontSize:13}}>Hacé click en "Generar" para calcular los breaks del día seleccionado.</div>
                  </div>
                ):(
                  <div style={card}>
                    <div style={{fontSize:13,color:C.textSec,marginBottom:"0.75rem"}}>
                      {sortedPlanned.length} breaks para {new Date(plannedDate+'T12:00:00').toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long'})}
                      {sortedPlanned.some(b=>b.reassigned)&&<span style={{marginLeft:8,color:C.warning}}>⚠ {sortedPlanned.filter(b=>b.reassigned).length} ajustados manualmente</span>}
                    </div>
                    <div style={{overflowX:"auto"}}>
                      <table style={{width:"100%",borderCollapse:"collapse",minWidth:600}}>
                        <thead><tr style={{background:C.bgSecondary}}>
                          <th {...SThPlanned("name",tH)}>Asesor{iconPlanned("name")}</th>
                          <th {...SThPlanned("dni",tH)}>Legajo{iconPlanned("dni")}</th>
                          <th {...SThPlanned("start_time",tH)}>Entrada{iconPlanned("start_time")}</th>
                          <th {...SThPlanned("end_time",tH)}>Salida{iconPlanned("end_time")}</th>
                          <th {...SThPlanned("break_start",tH)}>Break{iconPlanned("break_start")}</th>
                          <th style={tH}>Fin break</th>
                          <th {...SThPlanned("lunch_mins",tH)}>Almuerzo{iconPlanned("lunch_mins")}</th>
                          <th style={tH}>Ajustar</th>
                        </tr></thead>
                        <tbody>{sortedPlanned.map((b,i)=>(
                          <PlannedBreakRow key={b.id} b={b} i={i} onAdjust={adjustPlannedBreak}/>
                        ))}</tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ALERTAS */}
        {tab==="alertas"&&(
          <div>
            <div style={{marginBottom:"1rem"}}>
              <div style={{fontSize:15,fontWeight:600,color:C.gray900}}>Alertas</div>
              <div style={{fontSize:12,color:C.textSec,marginTop:3}}>Notificaciones de reasignación de breaks y eventos importantes.</div>
            </div>
            {pendingAlerts.length===0?(
              <div style={{...card,textAlign:"center",padding:"3rem",color:C.textTer}}>
                <div style={{fontSize:32,marginBottom:8}}>✅</div>
                <div style={{fontWeight:600}}>Sin alertas pendientes</div>
              </div>
            ):(
              <div style={card}>
                {pendingAlerts.map((a,i)=>(
                  <div key={a.id||i} style={{padding:"12px 0",borderBottom:i<pendingAlerts.length-1?`1px solid ${C.border}`:"none"}}>
                    <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}>
                      <span style={{fontSize:13,fontWeight:600,color:C.gray900}}>
                        {a.type==="reassignment"?"🔄 Break reasignado":"⚠ Alerta"}
                      </span>
                      <span style={{fontSize:11,color:C.textTer}}>{new Date(a.timestamp).toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"})}</span>
                    </div>
                    {a.type==="reassignment"&&(
                      <div style={{fontSize:12,color:C.textSec}}>
                        <strong>{a.leaving}</strong> finalizó su sesión. Breaks reasignados: {a.changed?.map(c=>`${c.name} → ${c.breakStart}`).join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ANÁLISIS CMS */}
        {tab==="cms"&&(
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
              <input type="file" accept=".xlsx,.xls" onChange={handleLogueoUpload} ref={logueoRef}
                style={{display:"none"}} id="logueo-upload"/>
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
                    <thead><tr>{["Agente","Logueos","Login más temprano","Logout más tarde"].map(h=>(
                      <th key={h} style={tH}>{h}</th>
                    ))}</tr></thead>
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
        )}

        {/* CONFIGURACIÓN */}
        {tab==="config"&&(
          <div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
              <div style={card}>
                <div style={{fontSize:14,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>Requerido Claro</div>
                <div style={{fontSize:12,color:C.textSec,marginBottom:12}}>
                  Excel con requerido por intervalo (columnas H0000-H2330). El valor × 2 = asesores requeridos.
                </div>
                <input type="file" accept=".xlsx,.xls" onChange={handleClaroUpload}
                  style={{display:"none"}} id="claro-upload"/>
                <label htmlFor="claro-upload" style={{...btn(required?"":"yellow"),display:"inline-block",cursor:"pointer"}}>
                  {required?"✓ Requerido cargado — Actualizar":"📂 Cargar Excel Claro"}
                </label>
                {required&&(
                  <div style={{marginTop:8,fontSize:11,color:C.textTer}}>
                    Días: {Object.keys(required).join(", ")}
                  </div>
                )}
              </div>
              <div style={card}>
                <div style={{fontSize:14,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>Carga masiva de jornadas</div>
                <div style={{fontSize:12,color:C.textSec,marginBottom:12}}>
                  Acepta dos formatos: <br/>• Nómina: una hoja con un asesor por fila, columnas DOCUMENTO, APELLIDOS, NOMBRES, EQUIPO y LUNES…DOMINGO ("09:00 - 15:00" u "OFF"). El asesor entra con su DOCUMENTO como usuario y contraseña inicial. <br/>• Una hoja por día (LUNES a DOMINGO) con nombre, entrada, salida, legajo, contraseña, email y supervisor. Los asesores que no figuran en un día quedan de franco (OFF).
                </div>
                <input type="file" accept=".xlsx,.xls" onChange={handleJornadasUpload}
                  style={{display:"none"}} id="jornadas-upload"/>
                <label htmlFor="jornadas-upload" style={{...btn("yellow"),display:"inline-block",cursor:"pointer"}}>
                  📂 Cargar jornadas desde Excel
                </label>
              </div>
            </div>
            <div style={{...card,marginTop:16}}>
              <div style={{fontSize:14,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>Reasignación automática de breaks</div>
              <div style={{fontSize:12,color:C.textSec}}>
                Cuando un asesor hace un <strong>retiro anticipado</strong> (botón "Finalizar" en Sesiones), el sistema recalcula y reasigna automáticamente los breaks de todos los asesores que aún no tomaron su almuerzo. Los asesores con email configurado reciben también una notificación, y los supervisores configurados en Alertas también son notificados.
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
