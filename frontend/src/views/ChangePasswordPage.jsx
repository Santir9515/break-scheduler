import { useState } from "react";
import { authAPI } from "../api";
import { cardBox, btn, inp } from "../theme";
import { CLARO_LOGO, VN_LOGO } from "../components/Brand";

const MIN_PWD = 6; // misma regla que el servidor (el panel de plataforma pide 10)
const label = "block text-[12px] text-muted mb-1.25 font-medium";

// Validación local (el servidor vuelve a validar); devuelve el mensaje de error o ""
export const passwordError = ({current,next,repeat,dni,min=MIN_PWD,idLabel="tu legajo / DNI"}) => {
  if (!current||!next||!repeat) return "Completá los tres campos";
  if (next.length<min) return `La contraseña nueva debe tener al menos ${min} caracteres`;
  if (next!==repeat) return "Las contraseñas nuevas no coinciden";
  if (next===current) return "La contraseña nueva tiene que ser distinta de la actual";
  if (dni&&next.trim().toLowerCase()===String(dni).trim().toLowerCase()) return `La contraseña no puede ser ${idLabel}`;
  return "";
};

// Primer ingreso (o contraseña blanqueada por un supervisor): hay que elegir una contraseña propia para seguir.
// El panel de plataforma la reusa con su propia llamada, mínimo, identificador y textos
// (también para el cambio voluntario: cancelLabel "Volver").
export default function ChangePasswordPage({user,onChanged,onLogout,changePassword=authAPI.changePassword,
  min=MIN_PWD,idLabel="tu legajo / DNI",idText="legajo / DNI",cancelLabel="Salir",
  title="Elegí tu contraseña",intro="Antes de seguir, cambiá la contraseña inicial por una propia."}) {
  const [current,setCurrent]=useState("");
  const [next,setNext]=useState("");
  const [repeat,setRepeat]=useState("");
  const [err,setErr]=useState("");
  const [saving,setSaving]=useState(false);

  const submit=async ()=>{
    const e=passwordError({current,next,repeat,dni:user.dni??user.username,min,idLabel});
    setErr(e); if (e) return;
    setSaving(true);
    try {
      const res=await changePassword(current,next);
      onChanged({...user,...(res.user||res.admin)});
    } catch(err) {
      setErr(err?.error||"No se pudo cambiar la contraseña. Probá de nuevo.");
    } finally {
      setSaving(false);
    }
  };
  const onEnter=e=>e.key==="Enter"&&submit();
  const field=(id,text,value,set,ph)=>(
    <div className="mb-3.5">
      <label htmlFor={id} className={label}>{text}</label>
      <input id={id} type="password" value={value} onChange={e=>set(e.target.value)} onKeyDown={onEnter}
        placeholder={ph} autoComplete={id==="pwd-actual"?"current-password":"new-password"} className={inp}/>
    </div>
  );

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
            <div className="text-[20px] font-semibold text-ink mb-1">{title}</div>
            <div className="text-[13px] text-muted">
              Hola {user.name?.split(" ")[0]}. {intro}
            </div>
          </div>
          {field("pwd-actual","Contraseña actual",current,setCurrent,"La que usaste para entrar")}
          {field("pwd-nueva","Contraseña nueva",next,setNext,`Mínimo ${min} caracteres`)}
          {field("pwd-repetir","Repetí la contraseña nueva",repeat,setRepeat,"")}
          <div className="text-[11px] text-faint mb-4.5">No puede ser tu {idText} ni la contraseña actual.</div>
          {err&&<div role="alert" className="text-[12px] text-danger mb-3 bg-danger-bg py-2 px-2.5 rounded-md">{err}</div>}
          <button onClick={submit} disabled={saving} className={`${btn("primary","block")} ${saving?"opacity-70":""}`}>
            {saving?"Guardando...":"Guardar y continuar"}
          </button>
          <button onClick={onLogout} className="w-full mt-3 text-[12px] text-muted cursor-pointer bg-transparent">
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
