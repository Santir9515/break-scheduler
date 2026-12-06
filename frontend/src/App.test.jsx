import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { authAPI, sessionsAPI, usersAPI, schedulesAPI, connectSocket } from "./api";
import { apiSession } from "./test/helpers";

vi.mock("./api", () => import("./test/apiMock"));

const ADVISOR = {id:"u1",name:"Dana Fernandez",dni:"30111222",role:"advisor",startTime:"09:00",endTime:"15:00"};
const SUPERVISOR = {id:"a1",name:"Admin Demo",dni:"admin",role:"supervisor"};

const login = async (user,dni="30111222") => {
  await user.type(await screen.findByPlaceholderText("Ej: 12345678"),dni);
  await user.type(screen.getByPlaceholderText("••••••"),"secreta1{Enter}");
};

beforeEach(() => {
  sessionsAPI.list.mockResolvedValue([]);
  usersAPI.list.mockResolvedValue([]);
  schedulesAPI.required.mockResolvedValue({});
  schedulesAPI.weeklyAll.mockResolvedValue({});
  sessionsAPI.me.mockResolvedValue(apiSession(1,{name:ADVISOR.name}));
  sessionsAPI.create.mockResolvedValue({id:"s1"});
  sessionsAPI.end.mockResolvedValue({changed:[]});
});

describe("App", () => {
  it("sin token muestra el login", async () => {
    render(<App/>);
    expect(await screen.findByRole("button",{name:"Ingresar"})).toBeInTheDocument();
    expect(authAPI.me).not.toHaveBeenCalled();
  });

  it("con token válido entra directo", async () => {
    localStorage.setItem("bsched_token","t");
    authAPI.me.mockResolvedValue(SUPERVISOR);
    render(<App/>);
    expect(await screen.findByText("Supervisor")).toBeInTheDocument();
    expect(connectSocket).toHaveBeenCalled();
  });

  it("con token vencido lo borra y vuelve al login", async () => {
    localStorage.setItem("bsched_token","viejo");
    authAPI.me.mockRejectedValue({error:"Token inválido"});
    render(<App/>);
    expect(await screen.findByRole("button",{name:"Ingresar"})).toBeInTheDocument();
    expect(localStorage.getItem("bsched_token")).toBeNull();
  });

  it("el supervisor entra sin confirmar jornada y puede cerrar sesión", async () => {
    const user=userEvent.setup();
    authAPI.login.mockResolvedValue({user:SUPERVISOR,todaySchedule:null});
    render(<App/>);
    await login(user,"admin");
    expect(await screen.findByText("Supervisor")).toBeInTheDocument();
    expect(sessionsAPI.create).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button",{name:"Cerrar sesión"}));
    expect(await screen.findByRole("button",{name:"Ingresar"})).toBeInTheDocument();
    expect(authAPI.logout).toHaveBeenCalled();
    expect(sessionsAPI.end).not.toHaveBeenCalled(); // el supervisor no tiene sesión de trabajo
  });

  it("el asesor confirma (o corrige) su jornada, se crea la sesión y al salir se cierra", async () => {
    const user=userEvent.setup();
    authAPI.login.mockResolvedValue({user:ADVISOR,todaySchedule:{start:"09:00",end:"15:00"}});
    render(<App/>);
    await login(user);
    expect(await screen.findByText("Confirmá tu jornada de hoy")).toBeInTheDocument();
    expect(screen.getByText(/Almuerzo asignado:/)).toHaveTextContent("30 min");
    const salida=screen.getByDisplayValue("15:00");
    await user.clear(salida);
    await user.type(salida,"18:00");
    expect(screen.getByText(/Diferente a la planificación \(09:00–15:00\)/)).toBeInTheDocument();
    expect(screen.getByText(/Almuerzo asignado:/)).toHaveTextContent("45 min");
    await user.click(screen.getByRole("button",{name:"Confirmar y entrar"}));
    expect(sessionsAPI.create).toHaveBeenCalledWith("09:00","18:00","09:00","15:00");
    expect(await screen.findByText("Tu jornada de hoy",{exact:false})).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("bsched_auth")).sessionId).toBe("s1");
    await user.click(screen.getByRole("button",{name:"Cerrar sesión"}));
    await waitFor(()=>expect(sessionsAPI.end).toHaveBeenCalledWith("s1"));
    expect(await screen.findByRole("button",{name:"Ingresar"})).toBeInTheDocument();
  });

  it("si no se puede crear la sesión avisa y vuelve a pedir la confirmación con lo ingresado", async () => {
    const user=userEvent.setup();
    const alert=vi.spyOn(window,"alert").mockImplementation(()=>{});
    authAPI.login.mockResolvedValue({user:ADVISOR,todaySchedule:{start:"09:00",end:"15:00"}});
    sessionsAPI.create.mockRejectedValue({error:"Ya tenés una sesión activa"});
    render(<App/>);
    await login(user);
    await user.click(await screen.findByRole("button",{name:"Confirmar y entrar"}));
    await waitFor(()=>expect(alert).toHaveBeenCalledWith("Ya tenés una sesión activa"));
    expect(await screen.findByText("Confirmá tu jornada de hoy")).toBeInTheDocument();
  });

  it("en su día de franco le avisa; puede volver o entrar igual", async () => {
    const user=userEvent.setup();
    authAPI.login.mockResolvedValue({user:ADVISOR,todaySchedule:"OFF"});
    render(<App/>);
    await login(user);
    expect(await screen.findByText("Hoy es tu día de franco")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Entendido"}));
    expect(await screen.findByRole("button",{name:"Ingresar"})).toBeInTheDocument();
    expect(sessionsAPI.create).not.toHaveBeenCalled();

    await user.clear(screen.getByPlaceholderText("Ej: 12345678"));
    await login(user);
    await user.click(await screen.findByRole("button",{name:"Igual estoy trabajando"}));
    expect(sessionsAPI.create).toHaveBeenCalledWith("09:00","15:00","09:00","15:00"); // con su horario habitual
  });

  it("en el primer ingreso pide cambiar la contraseña antes de confirmar la jornada", async () => {
    const user=userEvent.setup();
    authAPI.login.mockResolvedValue({user:{...ADVISOR,mustChangePassword:true},todaySchedule:{start:"09:00",end:"15:00"}});
    authAPI.changePassword.mockResolvedValue({token:"t2",user:{...ADVISOR,startTime:undefined,endTime:undefined,mustChangePassword:false}});
    render(<App/>);
    await login(user);
    expect(await screen.findByText("Elegí tu contraseña")).toBeInTheDocument();
    expect(screen.queryByText("Confirmá tu jornada de hoy")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Contraseña actual"),"secreta1");
    await user.type(screen.getByLabelText("Contraseña nueva"),"Mi-clave-9");
    await user.type(screen.getByLabelText("Repetí la contraseña nueva"),"Mi-clave-9{Enter}");
    expect(authAPI.changePassword).toHaveBeenCalledWith("secreta1","Mi-clave-9");
    // sigue el flujo normal con la jornada que trajo el login
    expect(await screen.findByText("Confirmá tu jornada de hoy")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Confirmar y entrar"}));
    expect(sessionsAPI.create).toHaveBeenCalledWith("09:00","15:00","09:00","15:00");
  });

  it("al recargar con el cambio pendiente vuelve a pedirlo y no conecta el socket", async () => {
    localStorage.setItem("bsched_token","t");
    authAPI.me.mockResolvedValue({...SUPERVISOR,mustChangePassword:true});
    render(<App/>);
    expect(await screen.findByText("Elegí tu contraseña")).toBeInTheDocument();
    expect(connectSocket).not.toHaveBeenCalled();
  });

  it("\"Mi contraseña\": el supervisor la cambia sin perder la sesión ni la vista", async () => {
    const user=userEvent.setup();
    localStorage.setItem("bsched_token","t");
    authAPI.me.mockResolvedValue(SUPERVISOR);
    authAPI.changePassword.mockResolvedValue({token:"t2",user:{...SUPERVISOR,mustChangePassword:false}});
    render(<App/>);
    await user.click(await screen.findByRole("button",{name:"Mi contraseña"}));
    expect(screen.getByText("Supervisor")).toBeInTheDocument(); // la vista sigue montada debajo
    await user.click(screen.getByRole("button",{name:"Volver"}));
    expect(screen.queryByLabelText("Contraseña actual")).not.toBeInTheDocument();
    expect(authAPI.changePassword).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button",{name:"Mi contraseña"}));
    await user.type(screen.getByLabelText("Contraseña actual"),"vieja-123");
    await user.type(screen.getByLabelText("Contraseña nueva"),"Nueva-1234");
    await user.type(screen.getByLabelText("Repetí la contraseña nueva"),"Nueva-1234{Enter}");
    expect(authAPI.changePassword).toHaveBeenCalledWith("vieja-123","Nueva-1234");
    expect(await screen.findByRole("status")).toHaveTextContent("Contraseña cambiada");
    expect(screen.queryByLabelText("Contraseña actual")).not.toBeInTheDocument();
    expect(authAPI.logout).not.toHaveBeenCalled();
  });

  it("\"Mi contraseña\" también está para el asesor, sin cortar su jornada", async () => {
    const user=userEvent.setup();
    authAPI.login.mockResolvedValue({user:ADVISOR,todaySchedule:{start:"09:00",end:"15:00"}});
    render(<App/>);
    await login(user);
    await user.click(await screen.findByRole("button",{name:"Confirmar y entrar"}));
    await user.click(await screen.findByRole("button",{name:"Mi contraseña"}));
    expect(screen.getByText("Tu jornada de hoy",{exact:false})).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Volver"}));
    expect(sessionsAPI.end).not.toHaveBeenCalled();
  });
});
