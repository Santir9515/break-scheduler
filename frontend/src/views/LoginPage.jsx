import { useState } from "react";
import { authAPI } from "../api";
import { C, card, btn, inp } from "../theme";
import { CLARO_LOGO, VN_LOGO } from "../components/Brand";

const label = {display:"block",fontSize:12,color:C.textSec,marginBottom:5,fontWeight:500};

export default function LoginPage({onLogin}) {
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
    <div style={{minHeight:"100vh",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:"2rem",background:C.bgSecondary,fontFamily:"system-ui,sans-serif"}}>
      <div style={{width:"100%",maxWidth:400}}>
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
            <label style={label}>Legajo / Usuario</label>
            <input value={dni} onChange={e=>setDni(e.target.value)} onKeyDown={onEnter} placeholder="Ej: 12345678" style={inp}/>
          </div>
          <div style={{marginBottom:18}}>
            <label style={label}>Contraseña</label>
            <input type="password" value={pwd} onChange={e=>setPwd(e.target.value)} onKeyDown={onEnter} placeholder="••••••" style={inp}/>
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
