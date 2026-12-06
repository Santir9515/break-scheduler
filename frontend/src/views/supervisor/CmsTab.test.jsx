import { describe, it, expect, vi } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import CmsTab from "./CmsTab";
import { advisor, xlsxFile } from "../../test/helpers";

vi.mock("../../api", () => import("../../test/apiMock"));

// El resultado vive en el padre (SupervisorView); acá se simula con un estado local
function Harness({showToast}) {
  const [cmsData,setCmsData]=useState(null);
  const advisors=[advisor(1,{name:"Dana Fernandez"})];
  const weekly={[advisor(1).dni]:Object.fromEntries(["domingo","lunes","martes","miércoles","jueves","viernes","sábado"].map(d=>[d,{start:"09:00",end:"15:00"}]))};
  return <CmsTab cmsData={cmsData} setCmsData={setCmsData} advisors={advisors} weekly={weekly} showToast={showToast}/>;
}

describe("Análisis CMS", () => {
  it("analiza el reporte y muestra un agente por fila con sus alertas", async () => {
    const showToast=vi.fn();
    render(<Harness showToast={showToast}/>);
    await userEvent.setup().upload(screen.getByLabelText("📂 Cargar Excel CMS"),xlsxFile({Reporte:[
      ["Agent Name","Login Time","Logout Time","Logout Reason","Date"],
      ["Dana Fernandez","09:12","12:00","break","2026-12-05"],
      ["Dana Fernandez","12:30","14:40","fin",""],
      ["Agente Externo","10:00","11:00","",""],
    ]}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith("Análisis cargado: 2 agentes, 1 con alertas"));
    expect(screen.getByText(/2 agentes analizados · 1 con alertas · fecha 2026-12-05/)).toBeInTheDocument();
    const dana=within(screen.getByText("Dana Fernandez").closest("tr"));
    expect(dana.getByText("09:00–15:00")).toBeInTheDocument();
    expect(dana.getByText("09:12")).toBeInTheDocument();
    expect(dana.getByText("14:40")).toBeInTheDocument();
    expect(dana.getByText(/12 min tarde/)).toBeInTheDocument();
    expect(dana.getByText(/20 min antes/)).toBeInTheDocument();
    expect(within(screen.getByText("Agente Externo").closest("tr")).getByText("Sin alertas")).toBeInTheDocument();
    expect(screen.queryByText(/No se reconocieron los encabezados/)).not.toBeInTheDocument();
  });

  it("avisa cuando no se reconocen los encabezados y usa A/D/F", async () => {
    const showToast=vi.fn();
    render(<Harness showToast={showToast}/>);
    await userEvent.setup().upload(screen.getByLabelText("📂 Cargar Excel CMS"),xlsxFile({R:[["a","b","c","d","e","f"],["Dana Fernandez","","","09:00","","15:00"]]}));
    expect(await screen.findByText(/No se reconocieron los encabezados/)).toBeInTheDocument();
  });

  it("si el archivo no tiene logueos no muestra resultados vacíos", async () => {
    const showToast=vi.fn();
    render(<Harness showToast={showToast}/>);
    await userEvent.setup().upload(screen.getByLabelText("📂 Cargar Excel CMS"),xlsxFile({R:[["Agent","Login Time","Logout Time"]]}));
    await waitFor(()=>expect(showToast).toHaveBeenCalledWith(expect.stringContaining("No se encontraron logueos"),"error"));
    expect(screen.queryByText(/agentes analizados/)).not.toBeInTheDocument();
  });
});
