import { useState, useEffect, useCallback } from "react";
import { platformAPI } from "../../api";
import { cardBox, card, btn, inp, tH, tD, tdEmpty, badge, headerBtn } from "../../theme";
import { useToast } from "../../hooks/useToast";
import Toast from "../../components/Toast";

const label = "block text-[12px] text-muted mb-1.25 font-medium";
const EMPTY = {name:"",slug:"",adminDni:"",adminName:"",adminPassword:""};

// "Claro Córdoba" → "claro-cordoba" (sugerencia de identificador; se puede editar)
export const slugify = s => s.normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase()
  .replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,50).replace(/-+$/,"");

function PlatformLogin({onLogin}) {
  const [username,setUsername]=useState("");
  const [pwd,setPwd]=useState("");
  const [err,setErr]=useState("");
  const [loading,setLoading]=useState(false);
  const submit=async ()=>{
    setErr(""); if (!username.trim()||!pwd) { setErr("Ingresá usuario y contraseña"); return; }
    setLoading(true);
    try { onLogin(await platformAPI.login(username.trim(),pwd)); }
    catch(e) { setErr(e?.error||"No se pudo conectar con el servidor"); }
    finally { setLoading(false); }
  };
  const onEnter=e=>e.key==="Enter"&&submit();
  return (
    <div className="min-h-screen flex items-center justify-center p-8 bg-page">
      <div className={`${cardBox} p-8 w-full max-w-100`}>
        <div className="text-center mb-6">
          <div className="text-[20px] font-semibold text-ink mb-1">Break Scheduler</div>
          <div className="text-[13px] text-muted">Panel de la plataforma</div>
        </div>
        <div className="mb-3.5">
          <label htmlFor="pl-user" className={label}>Usuario</label>
          <input id="pl-user" value={username} onChange={e=>setUsername(e.target.value)} onKeyDown={onEnter} autoComplete="username" className={inp}/>
        </div>
        <div className="mb-4.5">
          <label htmlFor="pl-pwd" className={label}>Contraseña</label>
          <input id="pl-pwd" type="password" value={pwd} onChange={e=>setPwd(e.target.value)} onKeyDown={onEnter} autoComplete="current-password" className={inp}/>
        </div>
        {err&&<div role="alert" className="text-[12px] text-danger mb-3 bg-danger-bg py-2 px-2.5 rounded-md">{err}</div>}
        <button onClick={submit} disabled={loading} className={`${btn("primary","block")} ${loading?"opacity-70":""}`}>
          {loading?"Ingresando...":"Ingresar"}
        </button>
      </div>
    </div>
  );
}

function NewTenantForm({onCreated,showToast}) {
  const [f,setF]=useState(EMPTY);
  const [slugTouched,setSlugTouched]=useState(false);
  const [err,setErr]=useState("");
  const [saving,setSaving]=useState(false);
  const set=k=>e=>{
    const v=e.target.value;
    setF(p=>({...p,[k]:v,...(k==="name"&&!slugTouched?{slug:slugify(v)}:{})}));
    if (k==="slug") setSlugTouched(true);
  };
  const submit=async ()=>{
    setErr("");
    if (!f.name.trim()||!f.slug.trim()||!f.adminDni.trim()||!f.adminPassword) { setErr("Completá nombre, identificador, legajo y contraseña inicial"); return; }
    if (f.adminPassword.length<6) { setErr("La contraseña inicial debe tener al menos 6 caracteres"); return; }
    setSaving(true);
    try {
      const t=await platformAPI.createTenant(f);
      showToast(`Cliente "${t.name}" creado: ${t.url}`);
      setF(EMPTY); setSlugTouched(false);
      onCreated(t);
    } catch(e) { setErr(e?.error||"No se pudo crear el cliente"); }
    finally { setSaving(false); }
  };
  const field=(id,k,text,props={})=>(
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      <input id={id} value={f[k]} onChange={set(k)} className={inp} {...props}/>
    </div>
  );
  return (
    <div className={`${card} mb-5`}>
      <div className="text-[14px] font-semibold text-ink mb-1">Nuevo cliente</div>
      <div className="text-[12px] text-muted mb-4">
        Se crea la organización con su campaña "General" y su primer supervisor, que cambia la contraseña inicial al entrar.
      </div>
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
        {field("nt-name","name","Nombre",{placeholder:"Ej: Claro Córdoba"})}
        <div>
          {field("nt-slug","slug","Identificador (subdominio)",{placeholder:"claro-cordoba"})}
          {f.slug&&<div className="text-[11px] text-faint mt-1">Van a entrar por {f.slug}.{window.location.hostname.replace(/^admin\./,"")}</div>}
        </div>
        {field("nt-dni","adminDni","Legajo / DNI del supervisor")}
        {field("nt-aname","adminName","Nombre del supervisor",{placeholder:"Opcional"})}
        {field("nt-pwd","adminPassword","Contraseña inicial del supervisor",{type:"password",autoComplete:"new-password"})}
      </div>
      {err&&<div role="alert" className="text-[12px] text-danger mt-3 bg-danger-bg py-2 px-2.5 rounded-md">{err}</div>}
      <button onClick={submit} disabled={saving} className={`${btn("primary")} mt-4 ${saving?"opacity-70":""}`}>
        {saving?"Creando...":"Crear cliente"}
      </button>
    </div>
  );
}

function TenantsTable({tenants,onToggle}) {
  return (
    <div className={`${cardBox} overflow-x-auto`}>
      <table className="w-full border-collapse">
        <thead><tr>
          {["Cliente","Dirección","Supervisores","Asesores","Sesiones activas","Estado",""].map(h=><th key={h} className={tH}>{h}</th>)}
        </tr></thead>
        <tbody>
          {tenants.length===0&&<tr><td colSpan={7} className={tdEmpty}>Todavía no hay clientes</td></tr>}
          {tenants.map(t=>(
            <tr key={t.id}>
              <td className={tD}>
                <div className="font-medium">{t.name}</div>
                <div className="text-[11px] text-faint">{t.slug}{t.isDefault?" · original (dominio base)":""}</div>
              </td>
              <td className={tD}><a href={t.url} target="_blank" rel="noreferrer" className="text-action">{t.url.replace(/^https:\/\//,"")}</a></td>
              <td className={tD}>{t.supervisors}</td>
              <td className={tD}>{t.advisors}</td>
              <td className={tD}>{t.active_sessions}</td>
              <td className={tD}><span className={badge(t.active?"success":"danger")}>{t.active?"Activo":"Inactivo"}</span></td>
              <td className={tD}>
                <button onClick={()=>onToggle(t)} className={btn(t.active?"danger":"","sm")}>
                  {t.active?"Desactivar":"Activar"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Panel de la plataforma: login propio (otro token que el de los clientes) y gestión de clientes
export default function PlatformApp() {
  const [admin,setAdmin]=useState(null);
  const [ready,setReady]=useState(false);
  const [tenants,setTenants]=useState([]);
  const [toast,showToast]=useToast();

  useEffect(()=>{
    if (!platformAPI.hasToken()) { setReady(true); return; }
    platformAPI.me().then(setAdmin).catch(()=>platformAPI.logout()).finally(()=>setReady(true));
  },[]);

  const load=useCallback(async ()=>{
    try { setTenants(await platformAPI.tenants()); }
    catch(e) { showToast(e?.error||"No se pudieron cargar los clientes","error"); }
  },[showToast]);
  useEffect(()=>{ if (admin) load(); },[admin,load]);

  const toggle=async t=>{
    if (t.active&&!window.confirm(`¿Desactivar "${t.name}"? Nadie de esa organización va a poder entrar y se cierran sus sesiones abiertas.`)) return;
    try {
      await platformAPI.updateTenant(t.id,{active:!t.active});
      showToast(`"${t.name}" ${t.active?"desactivado":"activado"}`,t.active?"warning":"success");
      load();
    } catch(e) { showToast(e?.error||"No se pudo actualizar el cliente","error"); }
  };

  if (!ready) return null;
  if (!admin) return <PlatformLogin onLogin={setAdmin}/>;
  return (
    <div className="text-ink min-h-screen bg-page">
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}
      <div className="bg-ink text-white flex items-center gap-3 flex-wrap py-3 px-5">
        <span className="font-semibold">Break Scheduler</span>
        <span className={badge("yellow")}>Plataforma</span>
        <div className="flex-1"/>
        <span className="text-[12px] text-white/60">{admin.name}</span>
        <button onClick={()=>{ platformAPI.logout(); setAdmin(null); }} className={headerBtn}>Cerrar sesión</button>
      </div>
      <div className="p-5 max-w-275 mx-auto">
        <NewTenantForm onCreated={load} showToast={showToast}/>
        <div className="text-[15px] font-semibold text-ink mb-3">Clientes ({tenants.length})</div>
        <TenantsTable tenants={tenants} onToggle={toggle}/>
      </div>
    </div>
  );
}
