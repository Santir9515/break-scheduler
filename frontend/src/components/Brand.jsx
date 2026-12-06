import { useTenant, TenantMark } from "../tenant";

const Divider = () => <div className="w-px h-6 bg-white/20"/>;

// Marca del cliente y nombre de la app para la barra oscura del encabezado
export default function Brand({titleWeight=500}) {
  const tenant=useTenant();
  return (
    <>
      {tenant&&<><TenantMark variant="header"/><Divider/></>}
      <span className={`text-[13px] text-yellow ${titleWeight===600?"font-semibold":"font-medium"}`}>Break Scheduler</span>
    </>
  );
}
