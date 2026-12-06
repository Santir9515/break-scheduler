import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChangePasswordPage, { passwordError } from "./ChangePasswordPage";
import { authAPI } from "../api";

vi.mock("../api", () => import("../test/apiMock"));

const USER = {id:"u1",name:"Dana Fernandez",dni:"30111222",role:"advisor",mustChangePassword:true};

const fill = async (user,{current="30111222",next="Clave-nueva1",repeat=next}={}) => {
  if (current) await user.type(screen.getByLabelText("Contraseña actual"),current);
  if (next) await user.type(screen.getByLabelText("Contraseña nueva"),next);
  if (repeat) await user.type(screen.getByLabelText("Repetí la contraseña nueva"),repeat);
  await user.click(screen.getByRole("button",{name:"Guardar y continuar"}));
};

describe("passwordError", () => {
  it("valida campos, largo, coincidencia, que cambie y que no sea el DNI", () => {
    const ok={current:"30111222",next:"Clave-nueva1",repeat:"Clave-nueva1",dni:"30111222"};
    expect(passwordError(ok)).toBe("");
    expect(passwordError({...ok,repeat:""})).toMatch(/tres campos/);
    expect(passwordError({...ok,next:"abc",repeat:"abc"})).toMatch(/al menos 6/);
    expect(passwordError({...ok,repeat:"otra-cosa"})).toMatch(/no coinciden/);
    expect(passwordError({...ok,next:"30111222",repeat:"30111222"})).toMatch(/distinta de la actual/);
    expect(passwordError({...ok,current:"vieja-1",next:"30111222",repeat:"30111222"})).toMatch(/legajo/);
  });
});

describe("ChangePasswordPage", () => {
  it("no llama al servidor si la validación falla", async () => {
    const user=userEvent.setup();
    render(<ChangePasswordPage user={USER} onChanged={vi.fn()} onLogout={vi.fn()}/>);
    await fill(user,{next:"Clave-nueva1",repeat:"Clave-otra1"});
    expect(screen.getByRole("alert")).toHaveTextContent("no coinciden");
    expect(authAPI.changePassword).not.toHaveBeenCalled();
  });

  it("cambia la contraseña y sigue con el usuario actualizado", async () => {
    const user=userEvent.setup();
    const onChanged=vi.fn();
    authAPI.changePassword.mockResolvedValue({token:"t2",user:{...USER,mustChangePassword:false}});
    render(<ChangePasswordPage user={{...USER,startTime:"09:00"}} onChanged={onChanged} onLogout={vi.fn()}/>);
    await fill(user);
    expect(authAPI.changePassword).toHaveBeenCalledWith("30111222","Clave-nueva1");
    // conserva lo que traía el login (jornada de hoy) y toma la marca nueva del servidor
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({mustChangePassword:false,startTime:"09:00"}));
  });

  it("muestra el error del servidor (por ejemplo, contraseña actual incorrecta)", async () => {
    const user=userEvent.setup();
    authAPI.changePassword.mockRejectedValue({error:"La contraseña actual no es correcta"});
    render(<ChangePasswordPage user={USER} onChanged={vi.fn()} onLogout={vi.fn()}/>);
    await fill(user,{current:"mala-123"});
    expect(await screen.findByRole("alert")).toHaveTextContent("La contraseña actual no es correcta");
  });

  it("permite salir sin cambiarla", async () => {
    const user=userEvent.setup();
    const onLogout=vi.fn();
    render(<ChangePasswordPage user={USER} onChanged={vi.fn()} onLogout={onLogout}/>);
    await user.click(screen.getByRole("button",{name:"Salir"}));
    expect(onLogout).toHaveBeenCalled();
  });
});
