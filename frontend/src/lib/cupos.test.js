import { describe, it, expect } from "vitest";
import { cuposText, cuposShort } from "./cupos";

describe("textos de cupos", () => {
  it("déficit: cuántos faltan y, si penaliza, cuántos para salir", () => {
    expect(cuposText({kind:"deficit",add:2,addToBand:0})).toBe("Faltan 2 asesores para el 100%");
    expect(cuposText({kind:"deficit",add:1,addToBand:1})).toBe("Faltan 1 asesor para el 100% · con 1 dejás de penalizar (90%)");
    expect(cuposShort({kind:"deficit",add:3,addToBand:1})).toBe("+3");
  });

  it("exceso: rango entre no penalizar y quedar en 100%", () => {
    expect(cuposText({kind:"exceso",removeToBand:1,removeMax:6})).toMatch(/entre 1 y 6 asesores/);
    expect(cuposText({kind:"exceso",removeToBand:1,removeMax:1})).toBe("Podés pasar 1 asesor a auxiliar (queda en 100%)");
    expect(cuposShort({kind:"exceso",removeToBand:1,removeMax:6})).toBe("−1 a −6");
  });

  it("sin cupos: está bien", () => {
    expect(cuposText(null)).toBe(null);
    expect(cuposShort(null)).toBe("OK");
  });
});
