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

  it("con la contraseña inicial pendiente pide cambiarla (mínimo 10) antes de mostrar el panel", async () => {
    const user=userEvent.setup();
    platformAPI.hasToken.mockReturnValue(true);
    platformAPI.me.mockResolvedValue({...ADMIN,username:"ana.ops",mustChangePassword:true});
    platformAPI.changePassword.mockResolvedValue({token:"t2",admin:{...ADMIN,username:"ana.ops",mustChangePassword:false}});
    render(<PlatformApp/>);
    expect(await screen.findByText("Elegí tu contraseña")).toBeInTheDocument();
    expect(platformAPI.tenants).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Contraseña actual"),"inicial-ana-1");
    await user.type(screen.getByLabelText("Contraseña nueva"),"corta-123");
    await user.type(screen.getByLabelText("Repetí la contraseña nueva"),"corta-123{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("al menos 10");
    await user.clear(screen.getByLabelText("Contraseña nueva"));
    await user.clear(screen.getByLabelText("Repetí la contraseña nueva"));
    await user.type(screen.getByLabelText("Contraseña nueva"),"ana.ops");
    await user.type(screen.getByLabelText("Repetí la contraseña nueva"),"ana.ops{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent(/al menos 10|nombre de usuario/);
    await user.clear(screen.getByLabelText("Contraseña nueva"));
    await user.clear(screen.getByLabelText("Repetí la contraseña nueva"));
    await user.type(screen.getByLabelText("Contraseña nueva"),"Ana-propia-2026");
    await user.type(screen.getByLabelText("Repetí la contraseña nueva"),"Ana-propia-2026{Enter}");
    expect(platformAPI.changePassword).toHaveBeenCalledWith("inicial-ana-1","Ana-propia-2026");
    expect(await screen.findByText("Clientes (2)")).toBeInTheDocument();
  });

  it("cambia la propia contraseña desde \"Mi contraseña\" y vuelve al panel", async () => {
    const user=await loggedIn();
    platformAPI.changePassword.mockResolvedValue({token:"t2",admin:{...ADMIN,mustChangePassword:false}});
    await user.click(screen.getByRole("button",{name:"Mi contraseña"}));
    await user.click(screen.getByRole("button",{name:"Volver"}));
    expect(screen.getByText("Clientes (2)")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Mi contraseña"}));
    await user.type(screen.getByLabelText("Contraseña actual"),"Plataforma-vieja");
    await user.type(screen.getByLabelText("Contraseña nueva"),"Plataforma-nueva");
    await user.type(screen.getByLabelText("Repetí la contraseña nueva"),"Plataforma-nueva");
    await user.click(screen.getByRole("button",{name:"Guardar y continuar"}));
    expect(platformAPI.changePassword).toHaveBeenCalledWith("Plataforma-vieja","Plataforma-nueva");
    expect(await screen.findByText(/Contraseña cambiada/)).toBeInTheDocument();
    expect(screen.getByText("Clientes (2)")).toBeInTheDocument();
  });

  it("administradores: lista, alta, blanqueo y baja (la cuenta propia no se toca)", async () => {
    const user=await loggedIn();
    platformAPI.admins.mockResolvedValue([
      {id:"p1",username:"admin",name:"Administrador",active:true,mustChangePassword:false,isMe:true},
      {id:"p2",username:"ana.ops",name:"Ana",active:true,mustChangePassword:true,isMe:false},
    ]);
    await user.click(screen.getByRole("button",{name:"Administradores"}));
    expect(await screen.findByText("Administradores (2)")).toBeInTheDocument();
    expect(within(screen.getByText("admin").closest("tr")).queryByRole("button")).not.toBeInTheDocument();
    const ana=within(screen.getByText("ana.ops").closest("tr"));
    expect(ana.getByText("Debe cambiar la contraseña")).toBeInTheDocument();

    platformAPI.createAdmin.mockResolvedValue({id:"p3",username:"beto",name:"Beto",active:true,mustChangePassword:true});
    await user.type(screen.getByLabelText("Usuario"),"Beto");
    await user.type(screen.getByLabelText("Nombre"),"Beto");
    await user.type(screen.getByLabelText("Contraseña inicial"),"corta");
    await user.click(screen.getByRole("button",{name:"Crear administrador"}));
    expect(screen.getByRole("alert")).toHaveTextContent("al menos 10");
    await user.type(screen.getByLabelText("Contraseña inicial"),"-larga-1");
    await user.click(screen.getByRole("button",{name:"Crear administrador"}));
    expect(platformAPI.createAdmin).toHaveBeenCalledWith({username:"beto",name:"Beto",password:"corta-larga-1"});
    expect(await screen.findByText(/"beto" creado/)).toBeInTheDocument();

    platformAPI.updateAdmin.mockResolvedValue({});
    const prompt=vi.spyOn(window,"prompt").mockReturnValueOnce(null).mockReturnValueOnce("provisoria-123");
    await user.click(ana.getByRole("button",{name:"Blanquear contraseña"}));
    expect(platformAPI.updateAdmin).not.toHaveBeenCalled();
    await user.click(ana.getByRole("button",{name:"Blanquear contraseña"}));
    expect(platformAPI.updateAdmin).toHaveBeenCalledWith("p2",{password:"provisoria-123"});
    expect(prompt).toHaveBeenCalledTimes(2);

    vi.spyOn(window,"confirm").mockReturnValue(true);
    await user.click(ana.getByRole("button",{name:"Desactivar"}));
    expect(platformAPI.updateAdmin).toHaveBeenLastCalledWith("p2",{active:false});
    expect(await screen.findByText('"ana.ops" desactivado')).toBeInTheDocument();
  });

  it("sube, valida y quita el logo de un cliente", async () => {
    const user=userEvent.setup({applyAccept:false});
    platformAPI.tenants.mockResolvedValue([{...T1,logoUrl:"/api/logos/t1?v=1"},{...T2,logoUrl:null}]);
    await loggedIn();
    expect(screen.getByRole("img",{name:"Logo de Claro Argentina"})).toHaveAttribute("src","/api/logos/t1?v=1");
    const fila2=within(screen.getByText("Cliente Dos").closest("tr"));
    expect(fila2.getByText("Sin logo")).toBeInTheDocument();

    await user.upload(screen.getByLabelText("Logo de Cliente Dos"),new File(["<svg/>"],"logo.svg",{type:"image/svg+xml"}));
    expect(await screen.findByText("El logo tiene que ser PNG, JPEG o WebP")).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Logo de Cliente Dos"),new File([new Uint8Array(500*1024+1)],"grande.png",{type:"image/png"}));
    expect(await screen.findByText("El logo no puede pesar más de 500 KB")).toBeInTheDocument();
    expect(platformAPI.setLogo).not.toHaveBeenCalled();

    platformAPI.setLogo.mockResolvedValue({logoUrl:"/api/logos/t2?v=2"});
    await user.upload(screen.getByLabelText("Logo de Cliente Dos"),new File([new Uint8Array([137,80,78,71])],"logo.png",{type:"image/png"}));
    await vi.waitFor(()=>expect(platformAPI.setLogo).toHaveBeenCalledWith("t2",expect.stringMatching(/^data:image\/png;base64,/)));
    expect(await screen.findByText('Logo de "Cliente Dos" actualizado')).toBeInTheDocument();

    vi.spyOn(window,"confirm").mockReturnValue(true);
    platformAPI.removeLogo.mockResolvedValue({logoUrl:null});
    await user.click(within(screen.getByText("Claro Argentina").closest("tr")).getByRole("button",{name:"Quitar"}));
    expect(platformAPI.removeLogo).toHaveBeenCalledWith("t1");
  });

  it("borra un cliente inactivo solo si se escribe su identificador", async () => {
    const user=userEvent.setup();
    platformAPI.tenants.mockResolvedValue([T1,{...T2,active:false}]);
    await loggedIn();
    // el original (aunque estuviera inactivo) y los activos no tienen "Borrar"
    expect(within(screen.getByText("Claro Argentina").closest("tr")).queryByRole("button",{name:"Borrar"})).not.toBeInTheDocument();
    const fila=within(screen.getByText("Cliente Dos").closest("tr"));
    const prompt=vi.spyOn(window,"prompt").mockReturnValueOnce(null).mockReturnValueOnce("otro").mockReturnValueOnce(" Cliente2 ");
    await user.click(fila.getByRole("button",{name:"Borrar"}));
    expect(prompt.mock.calls[0][0]).toMatch(/1 usuarios.*No se puede deshacer.*cliente2/s);
    await user.click(fila.getByRole("button",{name:"Borrar"}));
    expect(await screen.findByText("El identificador no coincide: no se borró nada")).toBeInTheDocument();
    expect(platformAPI.deleteTenant).not.toHaveBeenCalled();
    platformAPI.deleteTenant.mockResolvedValue({ok:true});
    await user.click(fila.getByRole("button",{name:"Borrar"}));
    expect(platformAPI.deleteTenant).toHaveBeenCalledWith("t2","cliente2");
    expect(await screen.findByText('"Cliente Dos" borrado')).toBeInTheDocument();
  });

  it("los clientes activos no muestran \"Borrar\"", async () => {
    await loggedIn();
    expect(screen.queryByRole("button",{name:"Borrar"})).not.toBeInTheDocument();
  });
});
