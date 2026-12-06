import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TenantProvider, TenantMark } from "./tenant";
import Brand from "./components/Brand";

const withTenant = (ui,tenant) => render(<TenantProvider value={tenant}>{ui}</TenantProvider>);

describe("Marca del cliente", () => {
  it("con logo muestra la imagen del cliente", () => {
    withTenant(<TenantMark/>,{slug:"claro",name:"Claro Argentina",logoUrl:"/api/logos/t1?v=1"});
    expect(screen.getByRole("img",{name:"Claro Argentina"})).toHaveAttribute("src","/api/logos/t1?v=1");
  });

  it("sin logo muestra el nombre", () => {
    withTenant(<TenantMark/>,{slug:"c2",name:"Cliente Dos",logoUrl:null});
    expect(screen.getByText("Cliente Dos")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("sin organización (panel de plataforma) no muestra nada, ni logos fijos", () => {
    withTenant(<Brand/>,null);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Break Scheduler")).toBeInTheDocument();
  });

  it("en el encabezado usa el logo del cliente", () => {
    withTenant(<Brand/>,{slug:"c2",name:"Cliente Dos",logoUrl:"/api/logos/t2?v=9"});
    expect(screen.getByRole("img",{name:"Cliente Dos"})).toHaveAttribute("src","/api/logos/t2?v=9");
  });
});
