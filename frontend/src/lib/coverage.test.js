import { describe, it, expect } from "vitest";
import { computeCoverage, deficitIntervals, excessIntervals, averageCompliance, breakImpacts, shiftSuggestions, coveredIdxs } from "./coverage";
import { advisor, weekOf, requiredDay, session } from "../test/helpers";

const at = (rows,iv) => rows.find(r=>r.interval===iv);

describe("cobertura por intervalo", () => {
  it("hoy cuenta a los logueados que no están en su break", () => {
    const sessions=[session(1),session(2,{breakStart:"13:00",lunchMins:45}),session(3,{active:true,startTime:"14:00",endTime:"22:00"})];
    const rows=computeCoverage({activeSessions:sessions,advisors:[],weekly:{},selectedDay:"lunes",reqForDay:requiredDay(2),isViewingToday:true});
    expect(at(rows,"10:00")).toMatchObject({required:2,real:2,active:2,compliance:100});
    expect(at(rows,"13:30")).toMatchObject({real:1,compliance:50}); // el 2 está en su break
    expect(at(rows,"14:00")).toMatchObject({real:3,compliance:150});
    expect(at(rows,"20:00")).toMatchObject({required:0,compliance:null});
  });

  it("otros días usa las jornadas planificadas (turnos nocturnos incluidos) y no las sesiones", () => {
    const advisors=[advisor(1),advisor(2),advisor(3)];
    const weekly={[advisor(1).dni]:weekOf("09:00","18:00"),[advisor(2).dni]:weekOf("22:00","06:00"),[advisor(3).dni]:weekOf("09:00","18:00")};
    const rows=computeCoverage({activeSessions:[session(9)],advisors,weekly,selectedDay:"martes",reqForDay:requiredDay(1,"00:00","24:00"),isViewingToday:false});
    expect(at(rows,"10:00")).toMatchObject({planned:2,active:2,compliance:200});
    expect(at(rows,"23:00")).toMatchObject({planned:1,compliance:100});
    expect(at(rows,"02:00").planned).toBe(0); // la madrugada del martes es del turno del lunes: no se cuenta acá
    const sabado=computeCoverage({activeSessions:[],advisors,weekly,selectedDay:"sábado",reqForDay:requiredDay(1),isViewingToday:false});
    expect(at(sabado,"10:00").planned).toBe(0); // franco
  });

  it("detecta déficit, exceso sobre 110% y promedia solo intervalos ya empezados", () => {
    const rows=[
      {interval:"09:00",required:10,active:8,compliance:80},
      {interval:"09:30",required:10,active:10,compliance:100},
      {interval:"10:00",required:10,active:13,compliance:130},
      {interval:"10:30",required:0,active:3,compliance:null},
    ];
    expect(deficitIntervals(rows).map(r=>r.interval)).toEqual(["09:00"]);
    expect(excessIntervals(rows)).toEqual([{...rows[2],maxAllowed:11,safeDisc:2}]); // nunca baja de ceil(10×1.1)
    expect(averageCompliance(rows,false,0)).toBe(103.3);
    expect(averageCompliance(rows,true,9*60+30)).toBe(90); // hoy a las 09:30: solo 09:00 y 09:30
  });
});

describe("breaks", () => {
  it("un break de 45 min ocupa los intervalos de 30 min que toca", () => {
    expect(coveredIdxs(13*60+15,45)).toEqual([26,27]);
    expect(coveredIdxs(13*60,45)).toEqual([26,27]);
    expect(coveredIdxs(13*60+30,45)).toEqual([27,28]);
  });

  it("marca impacto si el break deja un intervalo por debajo del requerido", () => {
    const s1=session(1,{breakStart:"13:00"}), s2=session(2);
    expect(breakImpacts(s1,[s1,s2],requiredDay(2))).toBe(true);  // queda 1 de 2
    expect(breakImpacts(s1,[s1,s2],requiredDay(1))).toBe(false); // queda 1 de 1
    expect(breakImpacts(session(3),[s1,s2],requiredDay(5))).toBe(false); // sin break asignado
  });
});

describe("sugerencias de corrimiento", () => {
  it("propone correr el horario de quien cubriría un intervalo en déficit", () => {
    const advisors=[advisor(1),advisor(2)];
    const weekly={[advisor(1).dni]:weekOf("09:00","15:00"),[advisor(2).dni]:weekOf("09:00","15:00")};
    const rows=computeCoverage({activeSessions:[],advisors,weekly,selectedDay:"lunes",reqForDay:requiredDay(1,"15:00","17:00"),isViewingToday:false});
    const {shifts}=shiftSuggestions({rows,advisors,weekly,selectedDay:"lunes"});
    expect(shifts).toHaveLength(2);
    expect(shifts[0]).toMatchObject({advisor:"Asesor 1",current:"09:00–15:00",proposed:"09:30–15:30",shift:"+0.5h",lunchMins:30});
  });

  it("no sugiere nada si no hay déficit", () => {
    const rows=computeCoverage({activeSessions:[],advisors:[],weekly:{},selectedDay:"lunes",reqForDay:{},isViewingToday:false});
    expect(shiftSuggestions({rows,advisors:[],weekly:{},selectedDay:"lunes"})).toBeNull();
  });
});
