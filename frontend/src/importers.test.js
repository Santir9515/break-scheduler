import { describe, it, expect } from "vitest";
import { isNominaSheet, parseNominaRows, parseRequiredRows, parseDaySheets, parseShiftCell, resolveDay } from "./importers";

const NOMINA_HEADER = ["LEGAJO","APELLIDOS","NOMBRES","DOCUMENTO","EQUIPO","LUNES","MARTES","MIÉRCOLES","JUEVES","VIERNES","SÁBADO","DOMINGO"];

describe("nómina", () => {
  it("se reconoce por DOCUMENTO y columnas de días", () => {
    expect(isNominaSheet([NOMINA_HEADER])).toBe(true);
    expect(isNominaSheet([["Nombre","Entrada","Salida"]])).toBe(false);
  });

  it("arma asesores (usuario y clave = DOCUMENTO) y jornadas con francos y turnos nocturnos", () => {
    const {advisors,schedules,errors}=parseNominaRows([NOMINA_HEADER,
      ["1","Fernandez","Dana","30.111.222","Sup A","09:00 - 15:00","9:00-15:00","OFF","","Franco","22:00 - 06:00","OFF"]]);
    expect(errors).toEqual([]);
    expect(advisors).toEqual([{dni:"30111222",name:"Dana Fernandez",password:"30111222",email:"",supervisorName:"Sup A"}]);
    const byDay=Object.fromEntries(schedules.map(s=>[s.dayName,s.isOff?"OFF":`${s.startTime}-${s.endTime}`]));
    expect(byDay).toEqual({lunes:"09:00-15:00",martes:"09:00-15:00","miércoles":"OFF",jueves:"OFF",viernes:"OFF","sábado":"22:00-06:00",domingo:"OFF"});
  });

  it("informa filas con problemas sin cargar nada a medias", () => {
    const {errors}=parseNominaRows([NOMINA_HEADER,
      ["1","A","B","","x","09:00 - 15:00"],
      ["2","C","D","12345","x","25:00 - 06:00"],
      ["3","E","F","40000000","x"],["4","G","H","40000000","x"],
    ]);
    expect(errors).toEqual([
      "Fila 2: falta DOCUMENTO",
      "Fila 3: la contraseña inicial tiene menos de 6 caracteres",
      "Fila 5: DOCUMENTO repetido (40000000)",
    ]);
    expect(parseShiftCell("25:00 - 06:00")).toBeNull();
  });
});

describe("requerido", () => {
  it("lee el formato con columnas Día y H0000…H2330 (valor × 2, redondeado hacia arriba)", () => {
    const header=["Periodo","Empresa","Día",...Array.from({length:48},(_,i)=>`H${String(Math.floor(i/2)).padStart(2,"0")}${i%2?"30":"00"}`),"Total"];
    const row=v=>Array.from({length:48},()=>v);
    const {required,errors}=parseRequiredRows([header,["2026","VIR","Miércoles",...row("1.69"),"x"],["2026","VIR","sábado",...row(3)]]);
    expect(errors).toEqual([]);
    expect(Object.keys(required)).toEqual(["miércoles","sábado"]);
    expect(required["miércoles"]["12:00"]).toBe(4);
    expect(required["sábado"]["23:30"]).toBe(6);
  });

  it("sigue aceptando el formato viejo (día en B, intervalos desde C) y avisa días inválidos", () => {
    const vals=Array.from({length:48},(_,i)=>i===20?"2.5":"0");
    const {required,errors}=parseRequiredRows([["x","dia"],["","lunes",...vals],["","funday",...vals]]);
    expect(required.lunes["10:00"]).toBe(5);
    expect(errors).toEqual(['Fila 3: día no reconocido "funday"']);
  });
});

describe("una hoja por día", () => {
  it("une asesores entre hojas y marca franco a quien no figura un día cargado", () => {
    const {advisors,schedules,loadedDays}=parseDaySheets([
      {name:"LUNES",rows:[["h"],["Ana","09:00","18:00","111","clave1","ana@x.com","Sup A"],["Beto","","","222"]]},
      {name:"Martes",rows:[["h"],["Ana","0.375","0.75","111","","","Sup B"]]},
      {name:"LEEME",rows:[["h"],["no","1","2","999"]]},
    ]);
    expect(loadedDays).toEqual(["lunes","martes"]);
    expect(advisors).toEqual([
      {dni:"111",name:"Ana",password:"clave1",email:"ana@x.com",supervisorName:"Sup B"},
      {dni:"222",name:"Beto",password:"",email:"",supervisorName:""},
    ]);
    const get=(dni,day)=>schedules.find(s=>s.dni===dni&&s.dayName===day);
    expect(get("111","martes")).toMatchObject({isOff:false,startTime:"09:00",endTime:"18:00"}); // horas de Excel
    expect(get("222","lunes").isOff).toBe(true);  // sin horario
    expect(get("222","martes").isOff).toBe(true); // no figura
  });

  it("reconoce días con o sin tilde y en inglés", () => {
    expect(["MIERCOLES","Miércoles","wednesday","sabado"].map(resolveDay)).toEqual(["miércoles","miércoles","miércoles","sábado"]);
  });
});
