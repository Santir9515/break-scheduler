import { describe, it, expect } from "vitest";
import { analyzeCmsRows, detectCmsColumns } from "./cms";
import { advisor, weekOf } from "../test/helpers";

const advisors=[advisor(1,{name:"Dana Fernandez"}),advisor(2)];
const weekly={[advisor(1).dni]:weekOf("09:00","15:00"),[advisor(2).dni]:weekOf("22:00","06:00")};

describe("análisis CMS", () => {
  it("detecta columnas por encabezado y busca al asesor por nombre", () => {
    const r=analyzeCmsRows([["Agent Name","Login Time","Logout Time","Logout Reason"],
      ["Dana Fernandez","09:12:00","12:00:00","break"],["Dana Fernandez","12:30","14:40","fin"]],advisors,weekly,"lunes");
    expect(r.byHeader).toBe(true);
    const [d]=r.summary;
    expect(d).toMatchObject({name:"Dana Fernandez",firstLogin:552,lastLogout:880,totalWorked:298,plannedStart:540});
    expect(d.alerts.map(a=>a.type)).toEqual(["late_login","early_logout","short_hours"]);
    expect(d.alerts[0].msg).toContain("12 min tarde");
  });

  it("acepta horas de Excel numéricas y la fecha como número de serie", () => {
    const r=analyzeCmsRows([["Login ID","Fecha","Login","Logout"],[Number(advisor(1).dni),46361,0.375,0.625]],advisors,weekly,"lunes");
    expect(r.summary[0]).toMatchObject({name:"Dana Fernandez",firstLogin:540,lastLogout:900,alerts:[]});
    expect(r.date).toBe("05/12/2026");
  });

  it("sin encabezados reconocibles usa A/D/F/G y maneja turnos nocturnos", () => {
    const r=analyzeCmsRows([["x"],[advisor(2).dni,"","","22:00","","05:30","2026-12-05"]],advisors,weekly,"lunes");
    expect(r).toMatchObject({byHeader:false,total:1,date:"2026-12-05"});
    expect(r.summary[0].alerts.find(a=>a.type==="early_logout").msg).toContain("30 min antes");
  });

  it("marca reconexiones y caídas cortas", () => {
    const r=analyzeCmsRows([["Agent","Login Time","Logout Time"],
      ["X","09:00","09:02"],["X","09:05","12:00"],["X","12:10","18:00"]],[],{},"lunes");
    expect(r.summary[0].alerts.map(a=>a.type)).toEqual(["reconnections","drops"]);
    expect(detectCmsColumns(["AGENT NAME","LOGIN TIME","LOGOUT TIME"]).byHeader).toBe(true);
  });
});
