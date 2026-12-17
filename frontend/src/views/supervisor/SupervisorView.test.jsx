import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SupervisorView from "./SupervisorView";
import { sessionsAPI, usersAPI, schedulesAPI, breaksAPI, plannedAPI, alertsAPI, fakeSocket } from "../../api";
import { advisor, apiSession, weekOf, requiredDay, xlsxFile } from "../../test/helpers";
import { todayES, WEEK_DAYS } from "../../lib/time";

vi.mock("../../api", () => import("../../test/apiMock"));

const advisors=[advisor(1),advisor(2),advisor(3)];
const weekly=Object.fromEntries(advisors.map(a=>[a.dni,weekOf("09:00","18:00")]));
const required=Object.fromEntries(WEEK_DAYS.map(d=>[d,requiredDay(2)]));
const otherDay=WEEK_DAYS.find(d=>d!==todayES()&&d!=="sábado"&&d!=="domingo");

const renderView = async () => {
  const onLogout=vi.fn();
  render(<SupervisorView auth={{user:{name:"Admin Demo"}}} onLogout={onLogout}/>);
  await screen.findByText("2 activos");
  return {user:userEvent.setup(),onLogout};
};
const tab = name => screen.getByRole("button",{name});
const alertsTab = () => screen.getByRole("button",{name:/^Alertas/}); // "Alertas (n)" si hay sin ver
// Aviso que arma el servidor cuando el cierre de una sesión mueve breaks de otros
const REASSIGN = {id:"r1",type:"reassignment",reason:"supervisor",timestamp:"2026-12-06T17:00:00.000Z",
  leaving:"Asesor 1",changed:[{name:"Asesor 2",breakStart:"15:00",breakEnd:"15:45"}]};

beforeEach(() => {
  sessionsAPI.list.mockResolvedValue([apiSession(1,{break_start:"13:00:00",break_end:"13:45:00"}),apiSession(2)]);
  usersAPI.list.mockResolvedValue([{id:"admin",dni:"admin",name:"Admin",role:"supervisor"},...advisors]);
  schedulesAPI.required.mockResolvedValue(required);
  schedulesAPI.weeklyAll.mockResolvedValue(weekly);
  breaksAPI.assign.mockResolvedValue({break_start:"14:00:00",break_end:"14:45:00"});
  sessionsAPI.end.mockResolvedValue({changed:[{userId:"u2",breakStart:"15:00",breakEnd:"15:45"}],reassignment:REASSIGN});
  plannedAPI.list.mockResolvedValue({breaks:[]});
  alertsAPI.list.mockResolvedValue({alerts:[],seenAt:"2026-12-01T00:00:00.000Z"});
  alertsAPI.markSeen.mockResolvedValue({seenAt:new Date().toISOString()});
});

describe("Vista supervisor", () => {
  it("carga los datos y los muestra en encabezado, pestañas y dashboard", async () => {
    await renderView();
    expect(screen.getByText(/Admin Demo/)).toBeInTheDocument();
    expect(tab("Sesiones (2)")).toBeInTheDocument();
    expect(tab("Asesores (3)")).toBeInTheDocument(); // el supervisor no cuenta
    const metrica = label => screen.getAllByText(label)[0].parentElement; // la primera es la tarjeta (la otra, la leyenda)
    expect(within(metrica("Logueados ahora")).getByText("2")).toBeInTheDocument();
    expect(screen.getByText(`Curva de cumplimiento — ${todayES()}`)).toBeInTheDocument();
  });

  it("en otro día muestra la vista planificada con los programados", async () => {
    const {user}=await renderView();
    await user.click(screen.getByRole("button",{name:new RegExp(`^${otherDay}`,"i")}));
    expect(screen.getByText("Vista de planificación")).toBeInTheDocument();
    expect(within(screen.getByText("Programados").parentElement).getByText("3")).toBeInTheDocument();
    // 3 programados para 2 requeridos = 150%, pero no se sugiere desconectar: el tope es ceil(2×1.1) = 3
    expect(within(screen.getByText("Cumplimiento promedio").parentElement).getByText("150%")).toBeInTheDocument();
    expect(within(screen.getByText("Sobre 110%").parentElement).getByText("0")).toBeInTheDocument();
    expect(screen.getByText("Sin exceso detectado ✓")).toBeInTheDocument();
  });

  it("pide confirmación antes de finalizar una sesión", async () => {
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
    const {user}=await renderView();
    await user.click(tab("Sesiones (2)"));
    await user.click(within(screen.getByText("Asesor 1").closest("tr")).getByRole("button",{name:"Finalizar"}));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/^¿Finalizar la sesión de Asesor 1\?/));
    expect(sessionsAPI.end).not.toHaveBeenCalled();
  });

  it("finaliza una sesión: avisa las reasignaciones y deja una alerta", async () => {
    vi.spyOn(window,"confirm").mockReturnValue(true);
    const {user}=await renderView();
    await user.click(tab("Sesiones (2)"));
    await user.click(within(screen.getByText("Asesor 1").closest("tr")).getByRole("button",{name:"Finalizar"}));
    expect(await screen.findByText("Sesión finalizada. 1 break(s) reasignados.")).toBeInTheDocument();
    expect(sessionsAPI.end).toHaveBeenCalledWith("s1");
    await user.click(alertsTab());
    expect(screen.getByText("🔄 Break reasignado")).toBeInTheDocument();
    expect(screen.getByText(/fue desconectado\/a por un supervisor\. Breaks reasignados: Asesor 2 → 15:00/)).toBeInTheDocument();
    // el mismo aviso llega también por el socket: no se duplica ni repite el toast
    fakeSocket.emit("breaks:reassigned",REASSIGN);
    expect(await screen.findAllByText("🔄 Break reasignado")).toHaveLength(1);
    expect(screen.queryByText(/Mirá Alertas/)).not.toBeInTheDocument();
  });

  it("avisa cuando a un asesor no se le pudo asignar break (ya pasó su ventana)", async () => {
    const {user}=await renderView();
    fakeSocket.emit("breaks:reassigned",{id:"m1",type:"missed",timestamp:new Date().toISOString(),name:"Asesor 3",start:"08:00",end:"17:00"});
    expect(await screen.findByText("Asesor 3: ya pasó su horario de almuerzo, no se asignó break. Mirá Alertas.")).toBeInTheDocument();
    await user.click(alertsTab());
    expect(screen.getByText("⚠ Sin horario de break")).toBeInTheDocument();
    expect(screen.getByText(/entró cuando ya había pasado su ventana de almuerzo/)).toBeInTheDocument();
  });

  it("avisa las reasignaciones automáticas (sesión vencida) que llegan por el socket", async () => {
    const {user}=await renderView();
    const antes=sessionsAPI.list.mock.calls.length;
    fakeSocket.emit("breaks:reassigned",{...REASSIGN,id:"r2",reason:"auto",leaving:"Asesor 3"});
    expect(await screen.findByText("Sesión vencida de Asesor 3: 1 break(s) reasignados. Mirá Alertas.")).toBeInTheDocument();
    expect(sessionsAPI.list.mock.calls.length).toBeGreaterThan(antes); // refresca las sesiones
    await user.click(alertsTab());
    expect(screen.getByText(/superó su horario de salida y el sistema cerró la sesión/)).toBeInTheDocument();
  });

  it("al entrar muestra los avisos guardados en el servidor y cuenta los que no vio", async () => {
    alertsAPI.list.mockResolvedValue({seenAt:"2026-12-06T16:00:00.000Z",alerts:[
      {...REASSIGN,id:"viejo",timestamp:"2026-12-06T15:00:00.000Z"},
      {id:"m9",type:"missed",timestamp:"2026-12-06T18:00:00.000Z",name:"Asesor 3",start:"08:00",end:"17:00"},
    ]});
    const {user}=await renderView();
    expect(await screen.findByRole("button",{name:"Alertas (1)"})).toBeInTheDocument(); // solo el posterior al visto
    expect(screen.queryByText(/Mirá Alertas/)).not.toBeInTheDocument(); // los guardados no hacen saltar avisos
    await user.click(alertsTab());
    expect(screen.getByText("🔄 Break reasignado")).toBeInTheDocument();
    expect(screen.getByText("⚠ Sin horario de break")).toBeInTheDocument();
    expect(alertsAPI.markSeen).toHaveBeenCalled();
    await waitFor(()=>expect(tab("Alertas")).toBeInTheDocument()); // ya no quedan sin ver
  });

  it("un aviso que llega en vivo suma uno a la pestaña Alertas", async () => {
    await renderView();
    await waitFor(()=>expect(alertsAPI.list).toHaveBeenCalled());
    fakeSocket.emit("breaks:reassigned",{...REASSIGN,id:"r3",timestamp:new Date().toISOString()});
    expect(await screen.findByRole("button",{name:"Alertas (1)"})).toBeInTheDocument();
    expect(localStorage.getItem("bsched_pending_alerts")).toBeNull(); // ya no se guardan en el navegador
  });

  it("reasigna un break desde Sesiones y desde Breaks", async () => {
    const {user}=await renderView();
    await user.click(tab("Sesiones (2)"));
    await user.click(within(screen.getByText("Asesor 2").closest("tr")).getByRole("button",{name:"Reasignar"}));
    expect(await screen.findByText("Break reasignado: 14:00 — 14:45")).toBeInTheDocument();
    expect(breaksAPI.assign).toHaveBeenCalledWith("s2");
    await user.click(tab("Breaks"));
    const fila=within(screen.getByText("Asesor 1").closest("tr"));
    expect(fila.getByText("Impacta")).toBeInTheDocument(); // con 2 requeridos, su break deja 1
    expect(within(screen.getByText("Asesor 2").closest("tr")).getByText("Pendiente")).toBeInTheDocument();
  });

  it("refresca las sesiones con los eventos del socket", async () => {
    await renderView();
    const antes=sessionsAPI.list.mock.calls.length;
    sessionsAPI.list.mockResolvedValue([apiSession(1)]);
    fakeSocket.emit("session:ended",{});
    expect(await screen.findByText("1 activos")).toBeInTheDocument();
    expect(sessionsAPI.list.mock.calls.length).toBe(antes+1);
    expect(usersAPI.list).toHaveBeenCalledTimes(1); // el evento solo pide sesiones
  });

  it("conserva el análisis CMS al cambiar de pestaña", async () => {
    const {user}=await renderView();
    await user.click(tab("Análisis CMS"));
    await user.upload(screen.getByLabelText("📂 Cargar Excel CMS"),xlsxFile({R:[["Agent","Login Time","Logout Time"],["X","09:00","18:00"]]}));
    expect(await screen.findByText(/1 agentes analizados/)).toBeInTheDocument();
    await user.click(tab("Dashboard"));
    await user.click(tab("Análisis CMS"));
    expect(screen.getByText(/1 agentes analizados/)).toBeInTheDocument();
  });

  it("refresca todo con ↻ y cierra sesión", async () => {
    const {user,onLogout}=await renderView();
    await user.click(screen.getByRole("button",{name:"↻"}));
    await waitFor(()=>expect(usersAPI.list).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button",{name:"Cerrar sesión"}));
    expect(onLogout).toHaveBeenCalled();
  });
});
