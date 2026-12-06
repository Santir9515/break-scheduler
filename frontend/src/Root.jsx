import { useState, useEffect } from "react";
import { tenantAPI } from "./api";
import App from "./App";
import PlatformApp from "./views/platform/PlatformApp";
import { cardBox } from "./theme";
import { TenantProvider } from "./tenant";

// Según el dominio: panel de la plataforma (admin.<dominio>), la app del cliente o "organización no encontrada".
// Sin conexión se sigue a la app igual (el login mostrará el error de red).
export default function Root() {
  const [state,setState]=useState({status:"loading"});

  useEffect(()=>{
    tenantAPI.current()
      .then(t=>setState({status:t.kind==="platform"?"platform":"tenant",tenant:t}))
      .catch(err=>setState(typeof err?.error==="string"?{status:"notfound",msg:err.error}:{status:"tenant",tenant:null}));
  },[]);

  if (state.status==="loading") return null;
  if (state.status==="platform") return <PlatformApp/>;
  if (state.status==="notfound") return (
    <div className="min-h-screen flex items-center justify-center p-8 bg-page">
      <div className={`${cardBox} p-8 max-w-100 text-center`}>
        <div className="text-[18px] font-semibold text-ink mb-2">Organización no encontrada</div>
        <div className="text-[13px] text-muted">
          La dirección <strong>{window.location.hostname}</strong> no corresponde a ninguna organización activa.
          Revisá el enlace o consultá con tu supervisor.
        </div>
      </div>
    </div>
  );
  return <TenantProvider value={state.tenant}><App/></TenantProvider>;
}
