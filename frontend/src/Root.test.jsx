import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Root from "./Root";
import { tenantAPI, platformAPI } from "./api";

vi.mock("./api", () => import("./test/apiMock"));

describe("Root (según el dominio)", () => {
  it("en el dominio de un cliente muestra su login con el nombre de la organización", async () => {
    tenantAPI.current.mockResolvedValue({kind:"tenant",slug:"claro",name:"Claro Córdoba"});
    render(<Root/>);
    expect(await screen.findByText("Claro Córdoba")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Ingresar"})).toBeInTheDocument();
  });

  it("muestra el logo del cliente en el login", async () => {
    tenantAPI.current.mockResolvedValue({kind:"tenant",slug:"claro",name:"Claro Córdoba",logoUrl:"/api/logos/t1?v=5"});
    render(<Root/>);
    expect(await screen.findByRole("img",{name:"Claro Córdoba"})).toHaveAttribute("src","/api/logos/t1?v=5");
  });

  it("en admin.<dominio> muestra el panel de la plataforma", async () => {
    tenantAPI.current.mockResolvedValue({kind:"platform"});
    platformAPI.hasToken.mockReturnValue(false);
    render(<Root/>);
    expect(await screen.findByText("Panel de la plataforma")).toBeInTheDocument();
  });

  it("si el subdominio no es de ninguna organización activa, lo avisa", async () => {
    tenantAPI.current.mockRejectedValue({error:"Organización no encontrada o inactiva"});
    render(<Root/>);
    expect(await screen.findByText("Organización no encontrada")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Ingresar"})).not.toBeInTheDocument();
  });

  it("sin conexión sigue al login igual", async () => {
    tenantAPI.current.mockRejectedValue(new Error("Network Error"));
    render(<Root/>);
    expect(await screen.findByRole("button",{name:"Ingresar"})).toBeInTheDocument();
  });
});
