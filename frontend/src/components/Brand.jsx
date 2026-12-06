import CLARO_LOGO from "../assets/claro-logo.jpg";
import VN_LOGO from "../assets/vn-logo.jpg";
import { C } from "../theme";

const Divider = () => <div style={{width:1,height:24,background:"rgba(255,255,255,0.2)"}}/>;

// Logos y nombre de la app para la barra oscura del encabezado
export default function Brand({titleWeight=500}) {
  return (
    <>
      <img src={CLARO_LOGO} alt="Claro" style={{height:32,borderRadius:4}}/>
      <Divider/>
      <img src={VN_LOGO} alt="VN Global" style={{height:26,background:"#fff",borderRadius:4,padding:2}}/>
      <Divider/>
      <span style={{fontSize:13,fontWeight:titleWeight,color:C.yellow}}>Break Scheduler</span>
    </>
  );
}

export { CLARO_LOGO, VN_LOGO };
