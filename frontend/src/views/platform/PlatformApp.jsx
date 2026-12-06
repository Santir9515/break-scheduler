import { useState, useEffect, useCallback } from "react";
import { platformAPI, apiAsset } from "../../api";
import { cardBox, card, btn, inp, tH, tD, tdEmpty, badge, headerBtn } from "../../theme";
import { useToast } from "../../hooks/useToast";
import Toast from "../../components/Toast";
import ChangePasswordPage from "../ChangePasswordPage";

const label = "block text-[12px] text-muted mb-1.25 font-medium";
const EMPTY = {name:"",slug:"",adminDni:"",adminName:"",adminPassword:""};
const PLATFORM_MIN_PWD = 10; // misma regla que el servidor
const tabClass = active =>
  `py-2.5 px-4 border-b-2 bg-transparent cursor-pointer text-[13px] whitespace-nowrap ${
    active?"border-yellow text-ink font-semibold":"border-transparent text-muted font-normal"}`;

// Opciones del cambio de contraseña del panel (obligatorio o voluntario)
const platformPwdProps = {
  changePassword:(c,n)=>platformAPI.changePassword(c,n),
  min:PLATFORM_MIN_PWD, idLabel:"tu nombre de usuario", idText:"nombre de usuario",
};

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

const LOGO_TYPES = ["image/png","image/jpeg","image/webp"];
const MAX_LOGO_BYTES = 500*1024; // mismo tope que el servidor

const readAsDataUrl = file => new Promise((resolve,reject)=>{
  const r=new FileReader();
  r.onload=()=>resolve(r.result);
  r.onerror=()=>reject(r.error);
  r.readAsDataURL(file);
});

// Logo de un cliente: miniatura, subir (o reemplazar) y quitar
function LogoCell({tenant,onChanged,showToast}) {
  const [busy,setBusy]=useState(false);
  const upload=async e=>{
    const file=e.target.files?.[0];
    e.target.value=""; // permite volver a elegir el mismo archivo
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) { showToast("El logo tiene que ser PNG, JPEG o WebP","error"); return; }
    if (file.size>MAX_LOGO_BYTES) { showToast("El logo no puede pesar más de 500 KB","error"); return; }
    setBusy(true);
    try {
      await platformAPI.setLogo(tenant.id,await readAsDataUrl(file));
      showToast(`Logo de "${tenant.name}" actualizado`);
      onChanged();
    } catch(err) { showToast(err?.error||"No se pudo subir el logo","error"); }
    finally { setBusy(false); }
  };
  const remove=async ()=>{
    if (!window.confirm(`¿Quitar el logo de "${tenant.name}"? Se va a mostrar su nombre en su lugar.`)) return;
    try { await platformAPI.removeLogo(tenant.id); showToast(`Logo de "${tenant.name}" quitado`); onChanged(); }
    catch(err) { showToast(err?.error||"No se pudo quitar el logo","error"); }
  };
  const id=`logo-${tenant.id}`;
  return (
    <div className="flex items-center gap-2">
      {tenant.logoUrl
        ?<img src={apiAsset(tenant.logoUrl)} alt={`Logo de ${tenant.name}`} className="h-8 max-w-24 object-contain border border-line rounded bg-white p-0.5"/>
        :<span className="text-[11px] text-faint">Sin logo</span>}
      <label htmlFor={id} className={`${btn("","sm")} ${busy?"opacity-70 pointer-events-none":""}`}>
        {busy?"Subiendo...":tenant.logoUrl?"Cambiar":"Subir logo"}
      </label>
      <input id={id} type="file" accept={LOGO_TYPES.join(",")} onChange={upload} className="hidden" aria-label={`Logo de ${tenant.name}`}/>
      {tenant.logoUrl&&<button onClick={remove} className="text-[11px] text-muted cursor-pointer bg-transparent underline">Quitar</button>}
    </div>
  );
}

function TenantsTable({tenants,onToggle,onDelete,onChanged,showToast}) {
  return (
    <div className={`${cardBox} overflow-x-auto`}>
      <table className="w-full border-collapse">
        <thead><tr>
          {["Cliente","Logo","Dirección","Supervisores","Asesores","Sesiones activas","Estado",""].map(h=><th key={h} className={tH}>{h}</th>)}
        </tr></thead>
        <tbody>
          {tenants.length===0&&<tr><td colSpan={8} className={tdEmpty}>Todavía no hay clientes</td></tr>}
          {tenants.map(t=>(
            <tr key={t.id}>
              <td className={tD}>
                <div className="font-medium">{t.name}</div>
                <div className="text-[11px] text-faint">{t.slug}{t.isDefault?" · original (dominio base)":""}</div>
              </td>
              <td className={tD}><LogoCell tenant={t} onChanged={onChanged} showToast={showToast}/></td>
              <td className={tD}><a href={t.url} target="_blank" rel="noreferrer" className="text-action">{t.url.replace(/^https:\/\//,"")}</a></td>
              <td className={tD}>{t.supervisors}</td>
              <td className={tD}>{t.advisors}</td>
              <td className={tD}>{t.active_sessions}</td>
              <td className={tD}><span className={badge(t.active?"success":"danger")}>{t.active?"Activo":"Inactivo"}</span></td>
              <td className={tD}>
                <div className="flex gap-2 whitespace-nowrap">
                  <button onClick={()=>onToggle(t)} className={btn(t.active?"danger":"","sm")}>
                    {t.active?"Desactivar":"Activar"}
                  </button>
                  {/* Borrar: solo inactivos y nunca el original (el servidor también lo exige) */}
                  {!t.active&&!t.isDefault&&<button onClick={()=>onDelete(t)} className={btn("danger","sm")}>Borrar</button>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EMPTY_ADMIN = {username:"",name:"",password:""};

// Administradores de la plataforma: alta (cambian la contraseña al entrar), blanqueo y baja.
// La cuenta propia no se toca acá (se usa "Mi contraseña"), así siempre queda al menos uno activo.
function AdminsSection({showToast}) {
  const [admins,setAdmins]=useState([]);
  const [f,setF]=useState(EMPTY_ADMIN);
  const [err,setErr]=useState("");
  const [saving,setSaving]=useState(false);

  const load=useCallback(async ()=>{
    try { setAdmins(await platformAPI.admins()); }
    catch(e) { showToast(e?.error||"No se pudieron cargar los administradores","error"); }
  },[showToast]);
  useEffect(()=>{ load(); },[load]);

  const create=async ()=>{
    setErr("");
    if (!f.username.trim()||!f.name.trim()||!f.password) { setErr("Completá usuario, nombre y contraseña inicial"); return; }
    if (f.password.length<PLATFORM_MIN_PWD) { setErr(`La contraseña inicial debe tener al menos ${PLATFORM_MIN_PWD} caracteres`); return; }
    setSaving(true);
    try {
      const a=await platformAPI.createAdmin({...f,username:f.username.trim().toLowerCase()});
      showToast(`Administrador "${a.username}" creado. Pasale la contraseña inicial: la cambia al entrar.`);
      setF(EMPTY_ADMIN); load();
    } catch(e) { setErr(e?.error||"No se pudo crear el administrador"); }
    finally { setSaving(false); }
  };
  const update=async (a,changes,msg)=>{
    try { await platformAPI.updateAdmin(a.id,changes); showToast(msg); load(); }
    catch(e) { showToast(e?.error||"No se pudo actualizar el administrador","error"); }
  };
  const reset=a=>{
    const pwd=window.prompt(`Contraseña provisoria para "${a.username}" (mínimo ${PLATFORM_MIN_PWD} caracteres). La va a tener que cambiar al entrar:`);
    if (pwd===null) return;
    if (pwd.length<PLATFORM_MIN_PWD) { showToast(`La contraseña debe tener al menos ${PLATFORM_MIN_PWD} caracteres`,"error"); return; }
    update(a,{password:pwd},`Contraseña de "${a.username}" blanqueada; se cerró su sesión`);
  };
  const toggle=a=>{
    if (a.active&&!window.confirm(`¿Desactivar a "${a.username}"? No va a poder entrar al panel y se cierra su sesión.`)) return;
    update(a,{active:!a.active},`"${a.username}" ${a.active?"desactivado":"activado"}`);
  };
  const field=(id,k,text,props={})=>(
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      <input id={id} value={f[k]} onChange={e=>setF(p=>({...p,[k]:e.target.value}))} className={inp} {...props}/>
    </div>
  );

  return (
    <>
      <div className={`${card} mb-5`}>
        <div className="text-[14px] font-semibold text-ink mb-1">Nuevo administrador</div>
        <div className="text-[12px] text-muted mb-4">Puede dar de alta y desactivar clientes y administradores. Cambia la contraseña inicial en su primer ingreso.</div>
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
          {field("na-user","username","Usuario",{placeholder:"ej: ana.ops",autoComplete:"off"})}
          {field("na-name","name","Nombre")}
          {field("na-pwd","password","Contraseña inicial",{type:"password",autoComplete:"new-password",placeholder:`Mínimo ${PLATFORM_MIN_PWD} caracteres`})}
        </div>
        {err&&<div role="alert" className="text-[12px] text-danger mt-3 bg-danger-bg py-2 px-2.5 rounded-md">{err}</div>}
        <button onClick={create} disabled={saving} className={`${btn("primary")} mt-4 ${saving?"opacity-70":""}`}>
          {saving?"Creando...":"Crear administrador"}
        </button>
      </div>
      <div className="text-[15px] font-semibold text-ink mb-3">Administradores ({admins.length})</div>
      <div className={`${cardBox} overflow-x-auto`}>
        <table className="w-full border-collapse">
          <thead><tr>{["Usuario","Nombre","Estado",""].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
          <tbody>
            {admins.map(a=>(
              <tr key={a.id}>
                <td className={tD}><span className="font-medium">{a.username}</span>{a.isMe&&<span className="text-[11px] text-faint"> · vos</span>}</td>
                <td className={tD}>{a.name}</td>
                <td className={tD}>
                  <span className={badge(a.active?"success":"danger")}>{a.active?"Activo":"Inactivo"}</span>
                  {a.active&&a.mustChangePassword&&<span className={`${badge("warning")} ml-1.5`}>Debe cambiar la contraseña</span>}
                </td>
                <td className={`${tD} whitespace-nowrap`}>
                  {!a.isMe&&<>
                    {a.active&&<button onClick={()=>reset(a)} className={`${btn("","sm")} mr-2`}>Blanquear contraseña</button>}
                    <button onClick={()=>toggle(a)} className={btn(a.active?"danger":"","sm")}>{a.active?"Desactivar":"Activar"}</button>
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// Panel de la plataforma: login propio (otro token que el de los clientes), clientes y administradores
export default function PlatformApp() {
  const [admin,setAdmin]=useState(null);
  const [ready,setReady]=useState(false);
  const [tenants,setTenants]=useState([]);
  const [view,setView]=useState("clientes"); // clientes | admins | password
  const [toast,showToast]=useToast();

  useEffect(()=>{
    if (!platformAPI.hasToken()) { setReady(true); return; }
    platformAPI.me().then(setAdmin).catch(()=>platformAPI.logout()).finally(()=>setReady(true));
  },[]);

  const load=useCallback(async ()=>{
    try { setTenants(await platformAPI.tenants()); }
    catch(e) { showToast(e?.error||"No se pudieron cargar los clientes","error"); }
  },[showToast]);
  useEffect(()=>{ if (admin&&!admin.mustChangePassword) load(); },[admin,load]);
  const logout=()=>{ platformAPI.logout(); setAdmin(null); setView("clientes"); };

  const toggle=async t=>{
    if (t.active&&!window.confirm(`¿Desactivar "${t.name}"? Nadie de esa organización va a poder entrar y se cierran sus sesiones abiertas.`)) return;
    try {
      await platformAPI.updateTenant(t.id,{active:!t.active});
      showToast(`"${t.name}" ${t.active?"desactivado":"activado"}`,t.active?"warning":"success");
      load();
    } catch(e) { showToast(e?.error||"No se pudo actualizar el cliente","error"); }
  };

  // Borrado definitivo: hay que escribir el identificador del cliente
  const remove=async t=>{
    const typed=window.prompt(
      `Esto BORRA "${t.name}" y todos sus datos: ${t.supervisors+t.advisors} usuarios, jornadas, requerido, sesiones y breaks. `+
      `No se puede deshacer (solo restaurando un backup).\n\nPara confirmar, escribí su identificador: ${t.slug}`);
    if (typed===null) return;
    if (typed.trim().toLowerCase()!==t.slug) { showToast("El identificador no coincide: no se borró nada","error"); return; }
    try {
      await platformAPI.deleteTenant(t.id,typed.trim().toLowerCase());
      showToast(`"${t.name}" borrado`,"warning");
      load();
    } catch(e) { showToast(e?.error||"No se pudo borrar el cliente","error"); }
  };

  if (!ready) return null;
  if (!admin) return <PlatformLogin onLogin={setAdmin}/>;
  // Alta o blanqueo hecho por otro administrador: primero elige su contraseña
  if (admin.mustChangePassword) return (
    <ChangePasswordPage {...platformPwdProps} user={admin} onChanged={setAdmin} onLogout={logout}/>
  );
  if (view==="password") return (
    <ChangePasswordPage {...platformPwdProps} user={admin} title="Mi contraseña" intro="Elegí una contraseña nueva."
      cancelLabel="Volver" onLogout={()=>setView("clientes")}
      onChanged={a=>{ setAdmin(a); setView("clientes"); showToast("Contraseña cambiada. Las otras sesiones abiertas se cerraron."); }}/>
  );
  return (
    <div className="text-ink min-h-screen bg-page">
      {toast&&<Toast msg={toast.msg} type={toast.type}/>}
      <div className="bg-ink text-white flex items-center gap-3 flex-wrap py-3 px-5">
        <span className="font-semibold">Break Scheduler</span>
        <span className={badge("yellow")}>Plataforma</span>
        <div className="flex-1"/>
        <span className="text-[12px] text-white/60">{admin.name}</span>
        <button onClick={()=>setView("password")} className={headerBtn}>Mi contraseña</button>
        <button onClick={logout} className={headerBtn}>Cerrar sesión</button>
      </div>
      <div className="bg-white border-b border-line flex px-4 overflow-x-auto">
        <button onClick={()=>setView("clientes")} className={tabClass(view==="clientes")}>Clientes</button>
        <button onClick={()=>setView("admins")} className={tabClass(view==="admins")}>Administradores</button>
      </div>
      <div className="p-5 max-w-275 mx-auto">
        {view==="clientes"&&<>
          <NewTenantForm onCreated={load} showToast={showToast}/>
          <div className="text-[15px] font-semibold text-ink mb-3">Clientes ({tenants.length})</div>
          <TenantsTable tenants={tenants} onToggle={toggle} onDelete={remove} onChanged={load} showToast={showToast}/>
        </>}
        {view==="admins"&&<AdminsSection showToast={showToast}/>}
      </div>
    </div>
  );
}
