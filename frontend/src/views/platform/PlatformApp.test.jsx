import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlatformApp, { slugify } from "./PlatformApp";
import { platformAPI } from "../../api";

vi.mock("../../api", () => import("../../test/apiMock"));

const ADMIN = {id:"p1",username:"admin",name:"Administrador de plataforma"};
const T1 = {id:"t1",name:"Claro Argentina",slug:"claro",active:true,isDefault:true,url:"https://breaks.ejemplo.com",
  supervisors:1,advisors:215,active_sessions:12};
const T2 = {id:"t2",name:"Cliente Dos",slug:"cliente2",active:true,isDefault:false,url:"https://cliente2.breaks.ejemplo.com",
  supervisors:1,advisors:0,active_sessions:0};

const loggedIn = async () => {
  platformAPI.hasToken.mockReturnValue(true);
  platformAPI.me.mockResolvedValue(ADMIN);
  render(<PlatformApp/>);
  await screen.findByText("Clientes (2)");
  return userEvent.setup();
};

beforeEach(() => {
  platformAPI.tenants.mockResolvedValue([T1,T2]);
});

describe("slugify", () => {
  it("arma un identificador válido a partir del nombre", () => {
    expect(slugify("Claro Córdoba")).toBe("claro-cordoba");
    expect(slugify("  ACME  S.A. (2) ")).toBe("acme-s-a-2");
    expect(slugify("x".repeat(60))).toHaveLength(50);
  });
});

describe("PlatformApp", () => {
  it("sin token pide usuario y contraseña, y entra", async () => {
    const user=userEvent.setup();
    platformAPI.hasToken.mockReturnValue(false);
    platformAPI.login.mockResolvedValue(ADMIN);
    render(<PlatformApp/>);
    await user.type(screen.getByLabelText("Usuario"),"admin");
    await user.type(screen.getByLabelText("Contraseña"),"Plataforma-1{Enter}");
    expect(platformAPI.login).toHaveBeenCalledWith("admin","Plataforma-1");
    expect(await screen.findByText("Clientes (2)")).toBeInTheDocument();
  });

  it("muestra el error de login", async () => {
    const user=userEvent.setup();
    platformAPI.hasToken.mockReturnValue(false);
    platformAPI.login.mockRejectedValue({error:"Usuario o contraseña incorrectos"});
    render(<PlatformApp/>);
    await user.type(screen.getByLabelText("Usuario"),"admin");
    await user.type(screen.getByLabelText("Contraseña"),"mala{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Usuario o contraseña incorrectos");
  });

  it("lista los clientes con su dirección y conteos", async () => {
    await loggedIn();
    const fila=within(screen.getByText("Claro Argentina").closest("tr"));
    expect(fila.getByText("breaks.ejemplo.com")).toHaveAttribute("href","https://breaks.ejemplo.com");
    expect(fila.getByText("215")).toBeInTheDocument();
    expect(fila.getByText(/original/)).toBeInTheDocument();
  });

  it("da de alta un cliente (el identificador se sugiere desde el nombre)", async () => {
    const user=await loggedIn();
    platformAPI.createTenant.mockResolvedValue({...T2,id:"t3",name:"Claro Córdoba",slug:"claro-cordoba",url:"https://claro-cordoba.breaks.ejemplo.com"});
    await user.type(screen.getByLabelText("Nombre"),"Claro Córdoba");
    expect(screen.getByLabelText("Identificador (subdominio)")).toHaveValue("claro-cordoba");
    await user.type(screen.getByLabelText("Legajo / DNI del supervisor"),"sup1");
    await user.type(screen.getByLabelText("Contraseña inicial del supervisor"),"inicial1");
    await user.click(screen.getByRole("button",{name:"Crear cliente"}));
    expect(platformAPI.createTenant).toHaveBeenCalledWith({name:"Claro Córdoba",slug:"claro-cordoba",adminDni:"sup1",adminName:"",adminPassword:"inicial1"});
    expect(await screen.findByText(/creado: https:\/\/claro-cordoba/)).toBeInTheDocument();
    expect(platformAPI.tenants).toHaveBeenCalledTimes(2); // recarga la lista
    expect(screen.getByLabelText("Nombre")).toHaveValue("");
  });

  it("valida el formulario y muestra el error del servidor", async () => {
    const user=await loggedIn();
    await user.click(screen.getByRole("button",{name:"Crear cliente"}));
    expect(screen.getByRole("alert")).toHaveTextContent("Completá nombre");
    platformAPI.createTenant.mockRejectedValue({error:'Ya existe un cliente con el identificador "claro"'});
    await user.type(screen.getByLabelText("Nombre"),"Claro");
    await user.type(screen.getByLabelText("Legajo / DNI del supervisor"),"sup1");
    await user.type(screen.getByLabelText("Contraseña inicial del supervisor"),"inicial1");
    await user.click(screen.getByRole("button",{name:"Crear cliente"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe un cliente");
  });

  it("desactiva un cliente después de confirmar", async () => {
    const user=await loggedIn();
    const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    platformAPI.updateTenant.mockResolvedValue({...T2,active:false});
    const boton=within(screen.getByText("Cliente Dos").closest("tr")).getByRole("button",{name:"Desactivar"});
    await user.click(boton);
    expect(platformAPI.updateTenant).not.toHaveBeenCalled();
    await user.click(boton);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(platformAPI.updateTenant).toHaveBeenCalledWith("t2",{active:false});
    expect(await screen.findByText('"Cliente Dos" desactivado')).toBeInTheDocument();
  });
});
