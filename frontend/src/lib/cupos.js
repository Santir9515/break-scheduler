// Textos de los cupos de cobertura que calcula el servidor (banda del cliente: 90% a 110%, objetivo 100%)
const asesores = n => `${n} asesor${n===1?"":"es"}`;

// Acción sugerida para un intervalo; null si está entre el 100% y el 110%
export const cuposText = c => {
  if (!c) return null;
  if (c.kind==="deficit") {
    return `Faltan ${asesores(c.add)} para el 100%`+(c.addToBand>0?` · con ${c.addToBand} dejás de penalizar (90%)`:"");
  }
  if (c.removeToBand===c.removeMax) return `Podés pasar ${asesores(c.removeMax)} a auxiliar (queda en 100%)`;
  return `Podés pasar a auxiliar entre ${c.removeToBand} y ${asesores(c.removeMax)} · con ${c.removeToBand} dejás de penalizar (110%), con ${c.removeMax} quedás en 100%`;
};

// Cupos en corto para la tabla: "+3" o "−1 a −4"
export const cuposShort = c => {
  if (!c) return "OK";
  if (c.kind==="deficit") return `+${c.add}`;
  return c.removeToBand===c.removeMax?`−${c.removeMax}`:`−${c.removeToBand} a −${c.removeMax}`;
};
