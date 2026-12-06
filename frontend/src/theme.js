// Clases de Tailwind compartidas (tema VN Global; la paleta está en index.css)

// Colores en hexadecimal: solo para lo que no acepta clases (gráficos de Recharts y SVG)
export const C = {
  yellow:     "#F5C800",
  yellowDark: "#D4AA00",
  gray500:    "#8A8A8A",
  gray300:    "#C8C8C8",
  border:     "#E5E5E5",
  bgTertiary: "#EFEFEF",
  textSec:    "#717171",
  success:    "#2E7D32",
  warning:    "#92600A",
};

// Tarjeta: cardBox sin padding, para las que usan otro
export const cardBox = "bg-white border border-line rounded-[10px] shadow-[0_1px_3px_rgba(0,0,0,0.05)]";
export const card = `${cardBox} px-5 py-4`;
// Recuadro de una métrica: metricBox sin fondo ni borde, para los que cambian de color
export const metricBox = "rounded-lg p-4";
export const metric = `${metricBox} bg-page border border-line`;
export const inp = "bg-white border border-line-strong rounded-md text-ink py-2 px-2.5 text-[13px] outline-none w-full box-border";
// Celdas de tabla. tdBase sin tamaño ni color de letra, para las celdas que usan otro
export const tH = "py-2.25 px-3 text-left text-[12px] text-muted font-medium border-b border-line bg-page";
export const tdBase = "py-2.25 px-3 border-b border-page";
export const tD = `${tdBase} text-[13px] text-ink`;
// Fila única de "sin datos" (más padding que una celda común)
export const tdEmpty = "border-b border-page text-[13px] text-center text-faint p-8";

// Botón. variante: "" (secundario), "primary", "yellow", "danger" o "accent" (amarillo con borde, en negrita).
// tamaño: padding y letra; por defecto 7px 16px y 13px.
const BTN_VARIANT = {
  "":      "border border-line-strong bg-transparent text-ink-soft font-normal",
  primary: "bg-ink text-white font-medium",
  yellow:  "bg-yellow text-ink font-medium",
  danger:  "border border-line-strong bg-danger-bg text-danger font-normal",
  accent:  "border border-line-strong bg-yellow text-ink font-semibold",
};
export const BTN_SIZE = {
  md: "py-1.75 px-4 text-[13px]",
  sm: "py-1.75 px-4 text-[11px]",   // botones dentro de tablas
  s12: "py-1.75 px-4 text-[12px]",
  pill: "py-1 px-3 text-[12px]",    // selector de día
  lg: "py-2.5 px-8 text-[14px]",
  block: "w-full p-2.75 text-[14px]",
};
export const btn = (v="",size="md") =>
  `rounded-md cursor-pointer transition-opacity duration-150 ${BTN_VARIANT[v]} ${BTN_SIZE[size]}`;

// Botón sobre la barra oscura del encabezado
export const headerBtn = "py-1.75 px-4 rounded-md cursor-pointer transition-opacity duration-150 bg-white/10 text-white border border-white/20 text-[12px] font-normal";

// Etiqueta de estado: "success", "danger", "warning", "yellow" o "info" (por defecto)
const BADGE = {
  success: "bg-success-bg text-success border-success-line",
  danger:  "bg-danger-bg text-danger border-danger-line",
  warning: "bg-warning-bg text-warning border-warning-line",
  yellow:  "bg-yellow-light text-yellow-dark border-yellow-line",
  info:    "bg-info-bg text-info border-info-line",
};
export const badge = t => `text-[11px] py-0.5 px-2 rounded font-medium border ${BADGE[t]||BADGE.info}`;

// Fondo oscuro de los modales
export const overlay = "fixed inset-0 z-[9998] bg-black/50 flex items-center justify-center p-4";

// Color de texto según cumplimiento: < 100% falta gente, > 110% sobra
export const complianceText = c => c<100?"text-danger":c>110?"text-warning":"text-success";
