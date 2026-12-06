import { useState } from "react";
import { authAPI } from "../api";
import { cardBox, btn, inp } from "../theme";
import { CLARO_LOGO, VN_LOGO } from "../components/Brand";

const label = "block text-[12px] text-muted mb-1.25 font-medium";

export default function LoginPage({onLogin,tenantName}) {
  const [dni,setDni]=useState("");
  const [pwd,setPwd]=useState("");
  const [err,setErr]=useState("");
  const [loading,setLoading]=useState(false);

  const submit=async ()=>{
    setErr(""); if (!dni.trim()||!pwd.trim()) { setErr("Ingresá tu legajo y contraseña"); return; }
    setLoading(true);
    try {
      const { user, todaySchedule } = await authAPI.login(dni.trim(), pwd);
      onLogin(user, todaySchedule);
    } catch(err) {
      setErr(err?.error || (err?.code==="ERR_NETWORK"||err?.message ? "No se pudo conectar con el servidor" : "Legajo o contraseña incorrectos"));
    } finally {
      setLoading(false);
    }
  };
  const onEnter=e=>e.key==="Enter"&&submit();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8 bg-page">
      <div className="w-full max-w-100">
        <div className="flex items-center justify-center gap-4 mb-8">
          <img src={CLARO_LOGO} alt="Claro" className="h-11 rounded-md"/>
          <div className="w-px h-9 bg-line"/>
          <img src={VN_LOGO} alt="VN Global" className="h-9"/>
        </div>
        <div className={`${cardBox} p-8`}>
          <div className="text-center mb-6">
            <div className="text-[20px] font-semibold text-ink mb-1">Break Scheduler</div>
            {tenantName&&<div className="text-[13px] font-medium text-ink mb-1">{tenantName}</div>}
            <div className="text-[13px] text-muted">Ingresá con tu legajo y contraseña</div>
          </div>
          <div className="mb-3.5">
            <label className={label}>Legajo / Usuario</label>
            <input value={dni} onChange={e=>setDni(e.target.value)} onKeyDown={onEnter} placeholder="Ej: 12345678" className={inp}/>
          </div>
          <div className="mb-4.5">
            <label className={label}>Contraseña</label>
            <input type="password" value={pwd} onChange={e=>setPwd(e.target.value)} onKeyDown={onEnter} placeholder="••••••" className={inp}/>
          </div>
          {err&&<div className="text-[12px] text-danger mb-3 bg-danger-bg py-2 px-2.5 rounded-md">{err}</div>}
          <button onClick={submit} disabled={loading} className={`${btn("primary","block")} ${loading?"opacity-70":""}`}>
            {loading?"Ingresando...":"Ingresar"}
          </button>
        </div>
      </div>
    </div>
  );
}
