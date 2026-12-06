import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import AdvisorView from "./AdvisorView";
import { TenantProvider } from "../../tenant";
import { sessionsAPI, breaksAPI, fakeSocket } from "../../api";
import { apiSession } from "../../test/helpers";

vi.mock("../../api", () => import("../../test/apiMock"));

const NOW = new Date(2026,11,7,11,0); // lunes 7/12 11:00
const minsAgo = m => new Date(NOW.getTime()-m*60000).toISOString();
const auth = (extra={}) => ({user:{id:"u1",name:"Dana Fernandez",dni:"30111222",email:"",...extra},sessionId:"s1"});
const metric = label => screen.getByText(label).nextSibling.textContent;

beforeEach(() => {
  vi.useFakeTimers({shouldAdvanceTime:true});
  vi.setSystemTime(NOW);
  vi.spyOn(window,"open").mockImplementation(()=>null);
});
afterEach(() => vi.useRealTimers());

describe("Vista asesor", () => {
  it("muestra la jornada y la cuenta regresiva hasta la asignación", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{login_time:minsAgo(10)}));
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    expect(screen.getByText("Cargando sesión...")).toBeInTheDocument();
    expect(await screen.findByText("Tu jornada de hoy · lunes")).toBeInTheDocument();
    expect(metric("Entrada")).toBe("09:00");
    expect(metric("Horas")).toBe("9.0h");
    expect(metric("Almuerzo")).toBe("45m");
    expect(screen.getByText("Tiempo para asignación")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument(); // minutos que faltan
    expect(screen.getByText("DF")).toBeInTheDocument(); // iniciales
  });

  it("muestra el break asignado", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{break_start:"13:00:00",break_end:"13:45:00"}));
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    expect(await screen.findByText("Almuerzo asignado")).toBeInTheDocument();
    expect(metric("Inicio")).toBe("13:00");
    expect(metric("Fin")).toBe("13:45");
    expect(metric("Duración")).toBe("45 min");
  });

  it("a los 30 min del login pide el break al servidor y avisa por pantalla y por mail", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{login_time:minsAgo(31)}));
    breaksAPI.assign.mockResolvedValue({break_start:"13:30:00",break_end:"14:15:00"});
    render(<AdvisorView auth={auth({email:"dana@x.com"})} onLogout={vi.fn()}/>);
    await screen.findByText("Tu jornada de hoy · lunes");
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    expect(breaksAPI.assign).toHaveBeenCalledWith("s1");
    expect(await screen.findByText("Tu almuerzo fue asignado: 13:30 — 14:15")).toBeInTheDocument();
    expect(metric("Inicio")).toBe("13:30");
    expect(window.open).toHaveBeenCalledWith(expect.stringMatching(/^mailto:dana@x\.com\?subject=Tu%20almuerzo%20fue%20asignado/),"_blank");
    expect(decodeURIComponent(window.open.mock.calls[0][0])).not.toMatch(/VN Global/); // sin firma fija de otra empresa
  });

  it("firma el correo con la organización del dominio", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{login_time:minsAgo(31)}));
    breaksAPI.assign.mockResolvedValue({break_start:"13:30:00",break_end:"14:15:00"});
    render(<TenantProvider value={{slug:"c2",name:"Cliente Dos",logoUrl:null}}>
      <AdvisorView auth={auth({email:"dana@x.com"})} onLogout={vi.fn()}/>
    </TenantProvider>);
    await screen.findByText("Tu jornada de hoy · lunes");
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    await vi.waitFor(()=>expect(window.open).toHaveBeenCalled());
    expect(decodeURIComponent(window.open.mock.calls[0][0])).toMatch(/Break Scheduler · Cliente Dos$/);
  });

  it("si la asignación falla la reintenta en el ciclo siguiente", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{login_time:minsAgo(40)}));
    breaksAPI.assign.mockRejectedValueOnce({error:"sin conexión"}).mockResolvedValue({break_start:"13:30:00",break_end:"14:15:00"});
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    await screen.findByText("Tu jornada de hoy · lunes");
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    expect(breaksAPI.assign).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Tu almuerzo fue asignado: 13:30 — 14:15")).toBeInTheDocument();
    expect(window.open).not.toHaveBeenCalled(); // sin email no abre el correo
  });

  it("si ya pasó su ventana de almuerzo no reintenta y lo explica", async () => {
    // al montar y en el primer ciclo, todavía sin marca; después el servidor ya la marcó
    sessionsAPI.me.mockResolvedValueOnce(apiSession(1,{login_time:minsAgo(40)}))
      .mockResolvedValueOnce(apiSession(1,{login_time:minsAgo(40)}))
      .mockResolvedValue(apiSession(1,{login_time:minsAgo(40),break_missed_at:new Date().toISOString()}));
    breaksAPI.assign.mockRejectedValue({code:"BREAK_WINDOW_PASSED",error:"Ya pasó el horario posible de almuerzo"});
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    await screen.findByText("Tu jornada de hoy · lunes");
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    expect(await screen.findByText("Sin horario de almuerzo para esta jornada")).toBeInTheDocument();
    await act(()=>vi.advanceTimersByTimeAsync(90000));
    expect(breaksAPI.assign).toHaveBeenCalledTimes(1); // no vuelve a pedirlo
  });

  it("detecta una reasignación y muestra el aviso", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{break_start:"13:00:00",break_end:"13:45:00"}));
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    await screen.findByText("Almuerzo asignado");
    sessionsAPI.me.mockResolvedValue(apiSession(1,{break_start:"14:00:00",break_end:"14:45:00"}));
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    expect(await screen.findByText("Tu almuerzo fue reasignado")).toBeInTheDocument();
    expect(screen.getByText("Nuevo inicio").nextSibling).toHaveTextContent("14:00");
    act(()=>screen.getByRole("button",{name:"Entendido"}).click());
    expect(screen.queryByText("Tu almuerzo fue reasignado")).not.toBeInTheDocument();
  });

  it("con el evento del socket recarga y avisa", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1));
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    await screen.findByText("Tu jornada de hoy · lunes");
    sessionsAPI.me.mockResolvedValue(apiSession(1,{break_start:"12:00:00",break_end:"12:45:00"}));
    await act(()=>fakeSocket.emit("break:assigned",{userId:"otro",breakStart:"10:00",breakEnd:"10:45"}));
    expect(screen.queryByText(/Tu almuerzo fue asignado/)).not.toBeInTheDocument();
    await act(()=>fakeSocket.emit("break:assigned",{userId:"u1",breakStart:"12:00",breakEnd:"12:45"}));
    expect(await screen.findByText("Tu almuerzo fue asignado: 12:00 — 12:45")).toBeInTheDocument();
  });

  it("avisa cuando falta poco para el almuerzo y cuando ya es la hora", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1,{break_start:"11:10:00",break_end:"11:55:00"}));
    const {unmount}=render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    expect(await screen.findByText("Tu almuerzo comienza en menos de 15 minutos ⏰")).toBeInTheDocument();
    unmount();
    vi.setSystemTime(new Date(2026,11,7,11,20));
    render(<AdvisorView auth={auth()} onLogout={vi.fn()}/>);
    expect(await screen.findByText("Es hora de tu almuerzo 🍽️")).toBeInTheDocument();
    expect(screen.getByText("Tenés hasta las 11:55. ¡Que disfrutes!")).toBeInTheDocument();
  });

  it("cierra sesión", async () => {
    sessionsAPI.me.mockResolvedValue(apiSession(1));
    const onLogout=vi.fn();
    render(<AdvisorView auth={auth()} onLogout={onLogout}/>);
    (await screen.findByRole("button",{name:"Cerrar sesión"})).click();
    await waitFor(()=>expect(onLogout).toHaveBeenCalled());
  });
});
