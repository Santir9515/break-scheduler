import CLARO_LOGO from "../assets/claro-logo.jpg";
import VN_LOGO from "../assets/vn-logo.jpg";

const Divider = () => <div className="w-px h-6 bg-white/20"/>;

// Logos y nombre de la app para la barra oscura del encabezado
export default function Brand({titleWeight=500}) {
  return (
    <>
      <img src={CLARO_LOGO} alt="Claro" className="h-8 rounded"/>
      <Divider/>
      {/* 26 px de logo + 2 px de margen blanco de cada lado */}
      <img src={VN_LOGO} alt="VN Global" className="h-7.5 bg-white rounded p-0.5"/>
      <Divider/>
      <span className={`text-[13px] text-yellow ${titleWeight===600?"font-semibold":"font-medium"}`}>Break Scheduler</span>
    </>
  );
}

export { CLARO_LOGO, VN_LOGO };
