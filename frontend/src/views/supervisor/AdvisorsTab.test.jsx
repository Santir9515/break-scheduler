import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdvisorsTab from "./AdvisorsTab";
import { usersAPI } from "../../api";
import { advisor, weekOf, session } from "../../test/helpers";

vi.mock("../../api", () => import("../../test/apiMock"));

let syncData, showToast;
const advisors=[advisor(1,{name:"Dana Fernandez",email:"dana@x.com"}),advisor(2,{name:"Beto Gómez"})];
const weekly={[advisor(1).dni]:weekOf("09:00","15:00")};
const renderTab = () => render(<AdvisorsTab advisors={advisors} weekly={weekly} activeSessions={[session(1)]} syncData={syncData} showToast={showToast}/>);
const field = name => screen.getByPlaceholderText(name);
const rowOf = name => screen.getByText(name).closest("tr");

beforeEach(() => {
  syncData=vi.fn().mockResolvedValue(); showToast=vi.fn();
  usersAPI.create.mockResolvedValue({});
  usersAPI.update.mockResolvedValue({});
  usersAPI.remove.mockResolvedValue({});
});

describe("Asesores", () => {
  it("lista asesores con su semana, el estado de hoy y francos", () => {
    renderTab();
    expect(screen.getByText("Asesores registrados (2)")).toBeInTheDocument();
    const dana=within(rowOf("Dana Fernandez"));
    expect(dana.getByText("Logueado")).toBeInTheDocument();
    expect(dana.getAllByText("09:00")).toHaveLength(5);
    expect(dana.getAllByText("OFF")).toHaveLength(2);
    const beto=within(rowOf("Beto Gómez"));
    expect(beto.getByText("Offline")).toBeInTheDocument();
    expect(beto.getAllByText("?")).toHaveLength(7); // sin jornada cargada
  });

  it("no da de alta un asesor con campos vacíos", async () => {
    const user=userEvent.setup();
    renderTab();
    await user.type(field("Juan Pérez"),"Nuevo");
    await user.click(screen.getByRole("button",{name:"Agregar asesor"}));
    expect(showToast).toHaveBeenCalledWith("Completá todos los campos","error");
    expect(usersAPI.create).not.toHaveBeenCalled();
  });

  it("da de alta un asesor, muestra el almuerzo calculado y limpia el formulario", async () => {
    const user=userEvent.setup();
    const {container}=renderTab();
    await user.type(field("Juan Pérez")," Juan Pérez ");
    await user.type(field("12345678"),"40111222");
    await user.type(field("contraseña"),"secreta1");
    const [entrada,salida]=container.querySelectorAll('input[type="time"]');
    await user.type(entrada,"09:00");
    await user.type(salida,"18:00");
    expect(screen.getByText("Almuerzo: 45 min (5 min/hora trabajada)")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"Agregar asesor"}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith(expect.stringContaining("agregado")));
    expect(usersAPI.create).toHaveBeenCalledWith(expect.objectContaining({name:"Juan Pérez",dni:"40111222",password:"secreta1",role:"advisor"}));
    expect(syncData).toHaveBeenCalledWith(true);
    expect(field("Juan Pérez")).toHaveValue("");
  });

  it("edita un asesor: sin contraseña nueva no la manda", async () => {
    const user=userEvent.setup();
    renderTab();
    await user.click(within(rowOf("Dana Fernandez")).getByRole("button",{name:"Editar"}));
    expect(screen.getByText("Editar asesor")).toBeInTheDocument();
    const nombre=field("Juan Pérez");
    await user.clear(nombre);
    await user.type(nombre,"Dana F.");
    await user.click(screen.getByRole("button",{name:"Guardar cambios"}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Asesor actualizado"));
    expect(usersAPI.update).toHaveBeenCalledWith("u1",{name:"Dana F.",email:"dana@x.com",supervisorName:"Sup A",password:undefined});
    expect(screen.getByText("Nuevo asesor")).toBeInTheDocument();
  });

  it("cancela la edición y elimina asesores", async () => {
    const user=userEvent.setup();
    renderTab();
    await user.click(within(rowOf("Beto Gómez")).getByRole("button",{name:"Editar"}));
    await user.click(screen.getByRole("button",{name:"Cancelar"}));
    expect(screen.getByText("Nuevo asesor")).toBeInTheDocument();
    await user.click(within(rowOf("Beto Gómez")).getByRole("button",{name:"Eliminar"}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Asesor eliminado"));
    expect(usersAPI.remove).toHaveBeenCalledWith("u2");
  });
});
