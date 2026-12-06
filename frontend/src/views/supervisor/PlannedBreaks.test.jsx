import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlannedBreaks from "./PlannedBreaks";
import { plannedAPI } from "../../api";

vi.mock("../../api", () => import("../../test/apiMock"));

const brk = (i,extra={}) => ({id:`b${i}`,name:`Asesor ${i}`,dni:`3000000${i}`,start_time:"09:00:00",end_time:"18:00:00",
  lunch_mins:45,break_start:`1${i}:00:00`,break_end:`1${i}:45:00`,reassigned:false,...extra});

let showToast;
beforeEach(() => {
  showToast=vi.fn();
  plannedAPI.list.mockResolvedValue({breaks:[brk(2),brk(1,{reassigned:true})]});
  plannedAPI.generate.mockResolvedValue({total:2,dayName:"lunes"});
  plannedAPI.adjust.mockResolvedValue({});
});

describe("Breaks planificados", () => {
  it("carga los breaks de la fecha, ordenados por inicio, y marca los ajustados", async () => {
    render(<PlannedBreaks date="2026-12-07" onDateChange={vi.fn()} showToast={showToast}/>);
    expect(await screen.findByText(/2 breaks para lunes, 7 de diciembre/)).toBeInTheDocument();
    expect(plannedAPI.list).toHaveBeenCalledWith("2026-12-07");
    expect(screen.getByText("⚠ 1 ajustados manualmente")).toBeInTheDocument();
    const nombres=screen.getAllByRole("row").slice(1).map(r=>within(r).getAllByRole("cell")[0].textContent);
    expect(nombres).toEqual(["Asesor 1","Asesor 2"]); // 11:00 antes que 12:00
  });

  it("ordena por otra columna al hacer click en el encabezado", async () => {
    const user=userEvent.setup();
    plannedAPI.list.mockResolvedValue({breaks:[brk(1,{name:"Zoe"}),brk(2,{name:"Ana"})]});
    render(<PlannedBreaks date="2026-12-07" onDateChange={vi.fn()} showToast={showToast}/>);
    await screen.findByText("Zoe");
    await user.click(screen.getByText("Asesor",{selector:"th"}));
    const nombres=()=>screen.getAllByRole("row").slice(1).map(r=>within(r).getAllByRole("cell")[0].textContent);
    expect(nombres()).toEqual(["Ana","Zoe"]);
    await user.click(screen.getByText("Asesor",{selector:"th"}));
    expect(nombres()).toEqual(["Zoe","Ana"]);
  });

  it("ajusta un break: recalcula el fin y guarda", async () => {
    render(<PlannedBreaks date="2026-12-07" onDateChange={vi.fn()} showToast={showToast}/>);
    const row=within((await screen.findByText("Asesor 1")).closest("tr"));
    expect(row.queryByRole("button",{name:"Guardar"})).not.toBeInTheDocument();
    fireEvent.change(row.getByDisplayValue("11:00"),{target:{value:"13:30"}});
    expect(row.getByText("14:15")).toBeInTheDocument();
    fireEvent.click(row.getByRole("button",{name:"Guardar"}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Break ajustado"));
    expect(plannedAPI.adjust).toHaveBeenCalledWith("b1","13:30",45);
    expect(plannedAPI.list).toHaveBeenCalledTimes(2); // recarga
  });

  it("genera los breaks y recarga", async () => {
    const user=userEvent.setup();
    plannedAPI.list.mockResolvedValueOnce({breaks:[]});
    render(<PlannedBreaks date="2026-12-07" onDateChange={vi.fn()} showToast={showToast}/>);
    expect(await screen.findByText("Sin breaks planificados")).toBeInTheDocument();
    await user.click(screen.getByRole("button",{name:"⚡ Generar / Regenerar"}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("✅ 2 breaks planificados para lunes"));
    expect(plannedAPI.generate).toHaveBeenCalledWith("2026-12-07");
    expect(await screen.findByText("Asesor 1")).toBeInTheDocument();
  });

  it("al cambiar la fecha avisa al padre, y con la fecha nueva recarga", async () => {
    const onDateChange=vi.fn();
    const {rerender,container}=render(<PlannedBreaks date="2026-12-07" onDateChange={onDateChange} showToast={showToast}/>);
    await screen.findByText("Asesor 1");
    fireEvent.change(container.querySelector('input[type="date"]'),{target:{value:"2026-12-08"}});
    expect(onDateChange).toHaveBeenCalledWith("2026-12-08");
    rerender(<PlannedBreaks date="2026-12-08" onDateChange={onDateChange} showToast={showToast}/>);
    await waitFor(()=>expect(plannedAPI.list).toHaveBeenLastCalledWith("2026-12-08"));
  });

  it("muestra el error al generar", async () => {
    const user=userEvent.setup();
    plannedAPI.generate.mockRejectedValue({error:"Sin jornadas para ese día"});
    render(<PlannedBreaks date="2026-12-07" onDateChange={vi.fn()} showToast={showToast}/>);
    await screen.findByText("Asesor 1");
    await user.click(screen.getByRole("button",{name:"⚡ Generar / Regenerar"}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Sin jornadas para ese día","error"));
  });
});
