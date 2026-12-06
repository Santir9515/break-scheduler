import { useState, useEffect, useCallback } from "react";
import { authAPI, sessionsAPI, connectSocket } from "./api";
import ScheduleConfirmModal from "./components/ScheduleConfirmModal";
import LoginPage from "./views/LoginPage";
import ChangePasswordPage from "./views/ChangePasswordPage";
import AdvisorView from "./views/advisor/AdvisorView";
import SupervisorView from "./views/supervisor/SupervisorView";

// Raíz: valida el token guardado, maneja login/logout y elige la vista según el rol.
// El asesor confirma su jornada antes de entrar (eso crea su sesión en el servidor).
// Con la contraseña inicial pendiente de cambio, primero se pide elegir una propia.
export default function App({tenant}) {
  const [auth,setAuth]=useState(null);
  const [ready,setReady]=useState(false);
  const [pendingLogin,setPendingLogin]=useState(null); // {user, todaySchedule}
  const [mustChange,setMustChange]=useState(null);     // {user, todaySchedule}: falta cambiar la contraseña

  useEffect(()=>{
    const token=localStorage.getItem("bsched_token");
    if (!token) { sessionStorage.removeItem("bsched_auth"); setReady(true); return; }
    authAPI.me().then(user=>{
      if (user.mustChangePassword) { setMustChange({user}); return; }
      const savedAuth=JSON.parse(sessionStorage.getItem("bsched_auth")||"null");
      setAuth(savedAuth||{user,sessionId:null});
      connectSocket();
    }).catch(()=>{
      // Token inválido o vencido: volver al login
      localStorage.removeItem("bsched_token");
      sessionStorage.removeItem("bsched_auth");
    }).finally(()=>setReady(true));
  },[]);

  const login=useCallback((user,sessionId)=>{
    const a={user,sessionId};
    setAuth(a);
    sessionStorage.setItem("bsched_auth",JSON.stringify(a));
    connectSocket();
  },[]);

  // Después del login en la API: el supervisor entra directo, el asesor confirma su jornada
  const requestLogin=useCallback((user,todaySchedule)=>{
    if (user.mustChangePassword) { setMustChange({user,todaySchedule}); return; }
    if (user.role!=="advisor") { login(user,null); return; }
    setPendingLogin({user,todaySchedule});
  },[login]);

  const confirmSchedule=useCallback(async (user,actualStart,actualEnd)=>{
    setPendingLogin(null);
    try {
      const session=await sessionsAPI.create(actualStart,actualEnd,user.startTime||actualStart,user.endTime||actualEnd);
      login(user,session.id);
    } catch(err) {
      // Sin conexión o error del servidor: no se crea ninguna sesión local, se vuelve a pedir la confirmación
      window.alert(err?.error||"No se pudo iniciar la sesión. Verificá tu conexión e intentá de nuevo.");
      setPendingLogin({user,todaySchedule:{start:actualStart,end:actualEnd}});
    }
  },[login]);

  const logout=useCallback(async ()=>{
    if (auth?.sessionId) {
      // El servidor cierra la sesión y reasigna los breaks pendientes del resto
      try { await sessionsAPI.end(auth.sessionId); } catch { /* se cierra igual del lado del cliente */ }
    }
    authAPI.logout();
    sessionStorage.removeItem("bsched_auth");
    setAuth(null);
  },[auth]);

  if (!ready) return null;

  if (mustChange) return (
    <ChangePasswordPage
      user={mustChange.user}
      onChanged={user=>{ setMustChange(null); requestLogin(user,mustChange.todaySchedule); }}
      onLogout={()=>{ authAPI.logout(); setMustChange(null); }}
    />
  );

  if (pendingLogin) return (
    <ScheduleConfirmModal
      user={pendingLogin.user}
      todaySchedule={pendingLogin.todaySchedule}
      onConfirm={(s,e)=>confirmSchedule(pendingLogin.user,s,e)}
      onClose={()=>setPendingLogin(null)}
    />
  );

  if (!auth) return <LoginPage onLogin={requestLogin} tenantName={tenant?.name}/>;
  if (auth.user.role==="supervisor") return <SupervisorView auth={auth} onLogout={logout}/>;
  return <AdvisorView auth={auth} onLogout={logout}/>;
}
