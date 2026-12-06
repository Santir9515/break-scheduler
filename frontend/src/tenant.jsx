import { createContext, useContext } from "react";
import { apiAsset } from "./api";

// Organización del dominio actual ({ slug, name, logoUrl } o null): la resuelve Root y la usan
// el login, el cambio de contraseña y los encabezados para mostrar la marca del cliente.
const TenantContext = createContext(null);
export const TenantProvider = TenantContext.Provider;
export const useTenant = () => useContext(TenantContext);

// Marca del cliente: su logo o, si no subió uno, su nombre. Sin organización (panel de plataforma), nada.
// variant "header": sobre la barra oscura; "page": login y cambio de contraseña.
export function TenantMark({variant="page"}) {
  const t=useTenant();
  if (!t) return null;
  const header=variant==="header";
  if (t.logoUrl) return (
    <img src={apiAsset(t.logoUrl)} alt={t.name}
      className={header?"h-7.5 max-w-40 object-contain bg-white rounded p-0.5":"h-12 max-w-60 object-contain rounded-md"}/>
  );
  return <span className={header?"text-[14px] font-semibold text-white":"text-[20px] font-semibold text-ink"}>{t.name}</span>;
}
