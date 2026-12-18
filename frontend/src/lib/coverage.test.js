import { describe, it, expect } from "vitest";
import { computeCoverage, deficitIntervals, excessIntervals, averageCompliance, breakImpacts, shiftSuggestions, coveredIdxs, buildActiveMap } from "./coverage";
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
    expect(at(rows,"02:00").planned).toBe(1); // la madrugada del martes la cubre el turno nocturno del lunes
    expect(at(rows,"06:00").planned).toBe(0);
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
    expect(excessIntervals(rows)).toEqual([{...rows[2],maxAllowed:11,safeDisc:2,maxDisc:3}]); // 110% de 10 = 11; 100% = 10
    // 110% de 55 = 60,5: con 61 sigue penalizando (antes se redondeaba para arriba y no lo marcaba)
    expect(excessIntervals([{interval:"11:00",required:55,active:61,compliance:111}])[0]).toMatchObject({safeDisc:1,maxDisc:6});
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

describe("turnos que cruzan la medianoche", () => {
  const night = (i,extra={}) => session(i,{startTime:"22:00",endTime:"06:00",lunchMins:40,...extra});
  const real = (sessions,iv) => at(computeCoverage({activeSessions:sessions,advisors:[],weekly:{},selectedDay:"lunes",reqForDay:{},isViewingToday:true}),iv).real;

  it("hoy siguen contando después de las 00:00, hasta el fin del turno", () => {
    const s=[night(1)];
    expect(real(s,"21:30")).toBe(0);
    expect(real(s,"22:00")).toBe(1);
    expect(real(s,"00:00")).toBe(1);
    expect(real(s,"05:30")).toBe(1);
    expect(real(s,"06:00")).toBe(0);
  });

  it("un break después de medianoche descuenta esos intervalos", () => {
    const s=[night(1,{breakStart:"02:00"})];
    expect(real(s,"01:30")).toBe(1);
    expect(real(s,"02:00")).toBe(0);
    expect(real(s,"02:30")).toBe(0);
    expect(real(s,"03:00")).toBe(1);
  });

  it("un break que empieza antes de las 00:00 también ocupa la media hora siguiente", () => {
    expect(coveredIdxs(23*60+45,40)).toEqual([47,0]);
    const a=buildActiveMap([night(1,{breakStart:"23:45"}),night(2)],null);
    expect([a[47],a[0],a[1]]).toEqual([2,1,2]); // las 23:30 se miden al inicio, antes del break
  });

  it("en lo planificado, de 00:00 a 06:00 cuenta el turno nocturno del día anterior", () => {
    const advisors=[advisor(1),advisor(2)];
    const weekly={
      [advisor(1).dni]:{domingo:{start:"22:00",end:"06:00"},lunes:"OFF"},
      [advisor(2).dni]:{domingo:"OFF",lunes:{start:"22:00",end:"06:00"}},
    };
    const lunes=computeCoverage({activeSessions:[],advisors,weekly,selectedDay:"lunes",reqForDay:{},isViewingToday:false});
    expect(at(lunes,"02:00").planned).toBe(1);   // el del domingo a la noche
    expect(at(lunes,"06:00").planned).toBe(0);
    expect(at(lunes,"22:00").planned).toBe(1);   // el del lunes a la noche
    expect(at(lunes,"23:30").planned).toBe(1);
    // el lunes es el día siguiente del domingo; el domingo, el del sábado (ninguno)
    const domingo=computeCoverage({activeSessions:[],advisors,weekly,selectedDay:"domingo",reqForDay:{},isViewingToday:false});
    expect(at(domingo,"02:00").planned).toBe(0);
    expect(at(domingo,"22:00").planned).toBe(1);
  });
});
