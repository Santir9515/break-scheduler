// Colores y estilos compartidos (tema VN Global)

export const C = {
  yellow:       "#F5C800",
  yellowDark:   "#D4AA00",
  yellowLight:  "#FFF8DC",
  yellowBorder: "#E8D878",
  gray900:      "#2D2D2D",
  gray700:      "#555555",
  gray500:      "#8A8A8A",
  gray300:      "#C8C8C8",
  gray100:      "#F5F5F5",
  gray50:       "#FAFAFA",
  white:        "#FFFFFF",
  danger:       "#D64545",
  dangerBg:     "#FEF2F2",
  dangerBorder: "#FCA5A5",
  success:      "#2E7D32",
  successBg:    "#F0FDF4",
  successBorder:"#86EFAC",
  warning:      "#92600A",
  warningLight: "#FEF3C7",
  warningBg:    "#FFFBEB",
  warningBorder:"#FDE68A",
  info:         "#1D5FA8",
  infoBg:       "#EFF6FF",
  infoBorder:   "#BFDBFE",
  border:       "#E5E5E5",
  borderDark:   "#CCCCCC",
  bg:           "#FFFFFF",
  bgSecondary:  "#F7F7F7",
  bgTertiary:   "#EFEFEF",
  text:         "#2D2D2D",
  textSec:      "#717171",
  textTer:      "#A0A0A0",
};

export const card = {background:C.white,border:`1px solid ${C.border}`,borderRadius:10,padding:"1rem 1.25rem",boxShadow:"0 1px 3px rgba(0,0,0,0.05)"};
export const metric = {background:C.bgSecondary,borderRadius:8,padding:"1rem",border:`1px solid ${C.border}`};
export const inp = {background:C.white,border:`1px solid ${C.borderDark}`,borderRadius:6,color:C.text,padding:"8px 10px",fontSize:13,outline:"none",width:"100%",boxSizing:"border-box"};
export const tH = {padding:"9px 12px",textAlign:"left",fontSize:12,color:C.textSec,fontWeight:500,borderBottom:`1px solid ${C.border}`,background:C.bgSecondary};
export const tD = {padding:"9px 12px",borderBottom:`1px solid ${C.bgSecondary}`,fontSize:13,color:C.text};

// Botón: "" (secundario), "primary", "yellow" o "danger"
export const btn = (v="") => ({
  padding:"7px 16px",borderRadius:6,
  border:v==="primary"?"none":v==="yellow"?"none":`1px solid ${C.borderDark}`,
  background:v==="primary"?C.gray900:v==="yellow"?C.yellow:v==="danger"?C.dangerBg:"transparent",
  color:v==="primary"?C.white:v==="yellow"?C.gray900:v==="danger"?C.danger:C.gray700,
  cursor:"pointer",fontSize:13,fontWeight:v==="primary"||v==="yellow"?500:400,
  transition:"opacity .15s"
});

// Botón sobre la barra oscura del encabezado
export const headerBtn = {...btn(),background:"rgba(255,255,255,0.1)",color:C.white,border:"1px solid rgba(255,255,255,0.2)",fontSize:12};

// Etiqueta de estado: "success", "danger", "warning", "yellow" o "info" (por defecto)
export const badgeStyle = t => ({
  fontSize:11,padding:"2px 8px",borderRadius:4,fontWeight:500,
  background:t==="success"?C.successBg:t==="danger"?C.dangerBg:t==="warning"?C.warningBg:t==="yellow"?C.yellowLight:C.infoBg,
  color:t==="success"?C.success:t==="danger"?C.danger:t==="warning"?C.warning:t==="yellow"?C.yellowDark:C.info,
  border:`1px solid ${t==="success"?C.successBorder:t==="danger"?C.dangerBorder:t==="warning"?C.warningBorder:t==="yellow"?C.yellowBorder:C.infoBorder}`
});

// Fondo oscuro de los modales
export const overlay = {position:"fixed",inset:0,zIndex:9998,background:"rgba(0,0,0,0.5)",display:"flex",alignItems:"center",justifyContent:"center",padding:"1rem"};

// Color según cumplimiento: < 100% falta gente, > 110% sobra
export const complianceColor = c => c<100?C.danger:c>110?C.warning:C.success;
