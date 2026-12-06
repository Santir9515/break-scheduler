import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LoginPage from "./LoginPage";
import { authAPI } from "../api";

vi.mock("../api", () => ({ authAPI: { login: vi.fn() } }));

const fill = async (user,dni,pwd) => {
  if (dni) await user.type(screen.getByPlaceholderText("Ej: 12345678"),dni);
  if (pwd) await user.type(screen.getByPlaceholderText("••••••"),pwd);
};

describe("LoginPage", () => {
  it("pide legajo y contraseña antes de llamar a la API", async () => {
    const user=userEvent.setup();
    render(<LoginPage onLogin={vi.fn()}/>);
    await user.click(screen.getByRole("button",{name:"Ingresar"}));
    expect(screen.getByText("Ingresá tu legajo y contraseña")).toBeInTheDocument();
    expect(authAPI.login).not.toHaveBeenCalled();
  });

  it("entra con Enter y pasa el usuario y la jornada de hoy", async () => {
    const user=userEvent.setup();
    const onLogin=vi.fn();
    authAPI.login.mockResolvedValue({user:{name:"Ana",role:"advisor"},todaySchedule:{start:"09:00",end:"18:00"}});
    render(<LoginPage onLogin={onLogin}/>);
    await fill(user," 30111222 ","secreta1{Enter}");
    expect(authAPI.login).toHaveBeenCalledWith("30111222","secreta1");
    expect(onLogin).toHaveBeenCalledWith({name:"Ana",role:"advisor"},{start:"09:00",end:"18:00"});
  });

  it("muestra el error del servidor", async () => {
    const user=userEvent.setup();
    authAPI.login.mockRejectedValue({error:"Credenciales inválidas"});
    render(<LoginPage onLogin={vi.fn()}/>);
    await fill(user,"admin","mala");
    await user.click(screen.getByRole("button",{name:"Ingresar"}));
    expect(await screen.findByText("Credenciales inválidas")).toBeInTheDocument();
  });

  it("avisa si no hay conexión", async () => {
    const user=userEvent.setup();
    authAPI.login.mockRejectedValue({code:"ERR_NETWORK"});
    render(<LoginPage onLogin={vi.fn()}/>);
    await fill(user,"admin","clave1");
    await user.click(screen.getByRole("button",{name:"Ingresar"}));
    expect(await screen.findByText("No se pudo conectar con el servidor")).toBeInTheDocument();
  });
});
