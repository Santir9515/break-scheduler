import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ConfigTab from "./ConfigTab";
import { usersAPI, schedulesAPI } from "../../api";
import { xlsxFile } from "../../test/helpers";

vi.mock("../../api", () => import("../../test/apiMock"));

const NOMINA = [["LEGAJO","APELLIDOS","NOMBRES","DOCUMENTO","EQUIPO","LUNES","MARTES","MIÉRCOLES","JUEVES","VIERNES","SÁBADO","DOMINGO"],
  ["1","Fernandez","Dana","30111222","Sup A","09:00 - 15:00","09:00 - 15:00","09:00 - 15:00","09:00 - 15:00","09:00 - 15:00","OFF","OFF"],
  ["2","Toledo","Silvana","22333444","Sup B","22:00 - 06:00","22:00 - 06:00","OFF","22:00 - 06:00","22:00 - 06:00","OFF","OFF"]];
const IVS = Array.from({length:48},(_,i)=>`H${String(Math.floor(i/2)).padStart(2,"0")}${i%2?"30":"00"}`);

let syncData, showToast;
const renderTab = (required=null) => render(<ConfigTab required={required} syncData={syncData} showToast={showToast}/>);
const upload = (label,file) => userEvent.setup().upload(screen.getByLabelText(label),file);

beforeEach(() => {
  syncData=vi.fn(); showToast=vi.fn();
  usersAPI.bulk.mockResolvedValue({ok:true});
  schedulesAPI.weeklyBulkByDni.mockResolvedValue({ok:true});
  schedulesAPI.requiredBulk.mockResolvedValue({ok:true});
});

describe("Configuración · carga de jornadas", () => {
  it("carga una nómina: crea asesores con su DOCUMENTO y guarda la semana", async () => {
    renderTab();
    await upload("📂 Cargar jornadas desde Excel",xlsxFile({Hoja1:NOMINA},"Nomina.xlsx"));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Nómina cargada: 2 asesores · 5 francos detectados"));
    expect(usersAPI.bulk).toHaveBeenCalledWith([
      {dni:"30111222",name:"Dana Fernandez",password:"30111222",email:"",supervisorName:"Sup A"},
      {dni:"22333444",name:"Silvana Toledo",password:"22333444",email:"",supervisorName:"Sup B"},
    ]);
    const schedules=schedulesAPI.weeklyBulkByDni.mock.calls[0][0];
    expect(schedules).toHaveLength(14);
    expect(schedules).toContainEqual({dni:"22333444",dayName:"lunes",isOff:false,startTime:"22:00",endTime:"06:00"});
    expect(syncData).toHaveBeenCalledWith(true);
  });

  it("carga el formato de una hoja por día", async () => {
    renderTab();
    await upload("📂 Cargar jornadas desde Excel",xlsxFile({
      LUNES:[["Nombre","Entrada","Salida","Legajo","Clave"],["Ana","09:00","18:00","111","clave1"]],
      MARTES:[["Nombre"],["Beto","10:00","19:00","222","clave2"]],
    }));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("2 asesores · 2 días leídos · 2 francos detectados"));
    expect(usersAPI.bulk.mock.calls[0][0].map(a=>a.dni)).toEqual(["111","222"]);
  });

  it("si el archivo no tiene un formato conocido, lo explica y no llama a la API", async () => {
    renderTab();
    await upload("📂 Cargar jornadas desde Excel",xlsxFile({Hoja1:[["Nombre","Entrada"],["Ana","09:00"]]}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith(expect.stringContaining("No se reconoció el formato. Hojas del archivo: Hoja1"),"error"));
    expect(usersAPI.bulk).not.toHaveBeenCalled();
  });

  it("no carga una nómina con filas inválidas", async () => {
    renderTab();
    await upload("📂 Cargar jornadas desde Excel",xlsxFile({Hoja1:[NOMINA[0],["1","Sin","Documento","","x","09:00 - 15:00"]]}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("No se cargó la nómina: Fila 2: falta DOCUMENTO","error"));
    expect(usersAPI.bulk).not.toHaveBeenCalled();
  });

  it("muestra el error del servidor", async () => {
    usersAPI.bulk.mockRejectedValue({error:"Máximo 5000 asesores por carga"});
    renderTab();
    await upload("📂 Cargar jornadas desde Excel",xlsxFile({Hoja1:NOMINA}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Máximo 5000 asesores por carga","error"));
    expect(schedulesAPI.weeklyBulkByDni).not.toHaveBeenCalled();
  });
});

describe("Configuración · requerido", () => {
  it("carga el requerido del cliente y lo guarda", async () => {
    renderTab();
    await upload("📂 Cargar Excel de requerido",xlsxFile({Hoja1:[["Periodo","Día",...IVS],["2026","lunes",...IVS.map(()=>1.5)],["2026","domingo",...IVS.map(()=>0)]]}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Requerido guardado (2 días)"));
    const sent=schedulesAPI.requiredBulk.mock.calls[0][0];
    expect(sent.lunes["10:30"]).toBe(3);
    expect(sent.domingo["10:30"]).toBe(0);
  });

  it("si ya hay requerido, el botón ofrece actualizarlo y lista los días", () => {
    renderTab({lunes:{},martes:{}});
    expect(screen.getByText("✓ Requerido cargado — Actualizar")).toBeInTheDocument();
    expect(screen.getByText("Días: lunes, martes")).toBeInTheDocument();
  });

  it("rechaza un requerido sin días reconocibles", async () => {
    renderTab();
    await upload("📂 Cargar Excel de requerido",xlsxFile({Datos:[["Periodo","Día",...IVS],["2026","feriado",...IVS.map(()=>1)]]}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith('No se cargó el requerido: Fila 2: día no reconocido "feriado"',"error"));
    expect(schedulesAPI.requiredBulk).not.toHaveBeenCalled();
  });
});
