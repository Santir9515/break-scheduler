import { useState, useCallback } from "react";
import { usersAPI } from "../../api";
import { card, btn, inp, tH, tD, tdBase, tdEmpty, badge } from "../../theme";
import { WEEK_DAYS, todayES, lunchFor } from "../../lib/time";

const EMPTY_ADV = {name:"",dni:"",password:"",email:"",supervisor:"",startTime:"",endTime:""};
const FIELDS = [
  {k:"name",l:"Nombre completo",ph:"Juan Pérez"},
  {k:"dni",l:"Legajo / DNI",ph:"12345678"},
  {k:"password",l:"Contraseña",ph:"contraseña"},
  {k:"email",l:"Email",ph:"juan@empresa.com",type:"email"},
  {k:"supervisor",l:"Supervisor a cargo",ph:"Nombre del supervisor"},
  {k:"startTime",l:"Entrada",type:"time"},
  {k:"endTime",l:"Salida",type:"time"},
];
const secondary = `${tdBase} text-[12px] text-muted`;

// Formulario de alta / edición de asesor
function AdvisorForm({advisor,editing,onChange,onSave,onCancel}) {
  return (
    <div className={`${card} mb-6`}>
      <div className="text-[14px] font-semibold mb-4 text-ink">{editing?"Editar asesor":"Nuevo asesor"}</div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-3 mb-3">
        {FIELDS.map(({k,l,ph,type="text"})=>(
          <div key={k}>
            <div className="text-[12px] text-muted mb-1 font-medium">{l}</div>
            <input type={type} value={advisor[k]||""} onChange={e=>onChange(k,e.target.value)} placeholder={ph} className={inp}/>
          </div>
        ))}
      </div>
      {advisor.startTime&&advisor.endTime&&(
        <div className="text-[12px] text-faint mb-3">
          Almuerzo: {lunchFor(advisor.startTime,advisor.endTime)} min (5 min/hora trabajada)
        </div>
      )}
      <div className="flex gap-2">
        {editing
          ?<><button onClick={onSave} className={btn("yellow")}>Guardar cambios</button><button onClick={onCancel} className={btn()}>Cancelar</button></>
          :<button onClick={onSave} className={btn("yellow")}>Agregar asesor</button>}
      </div>
    </div>
  );
}

// Celda de la semana: hora de entrada, OFF o "?" si no hay jornada cargada
function DayCell({ds,isToday}) {
  return (
    <td className={`border-b border-page text-[10px] py-1.5 px-1 text-center text-ink ${isToday?"bg-yellow/8":""}`}>
      {!ds?<span className="text-faint">?</span>
        :ds==="OFF"?<span className="text-faint text-[9px]">OFF</span>
        :<span className="text-ink">{ds.start.slice(0,5)}</span>}
    </td>
  );
}

export default function AdvisorsTab({advisors,weekly,activeSessions,syncData,showToast}) {
  const [newAdv,setNewAdv]=useState(EMPTY_ADV);
  const [editAdv,setEditAdv]=useState(null);
  const today=todayES();

  const addAdvisor=useCallback(async ()=>{
    const {name,dni,password,email,supervisor,startTime,endTime}=newAdv;
    if (!name.trim()||!dni.trim()||!password.trim()||!startTime||!endTime) { showToast("Completá todos los campos","error"); return; }
    try {
      await usersAPI.create({name:name.trim(),dni:dni.trim(),password,email:email.trim(),supervisorName:supervisor?.trim(),role:"advisor"});
      setNewAdv(EMPTY_ADV);
      await syncData(true);
      showToast(`${name} agregado`);
    } catch(err) {
      showToast(err?.error||"Error al agregar asesor","error");
    }
  },[newAdv,syncData,showToast]);

  const updateAdvisor=useCallback(async ()=>{
    try {
      await usersAPI.update(editAdv.id,{
        name:editAdv.name, email:editAdv.email,
        supervisorName:editAdv.supervisor, password:editAdv.password||undefined,
      });
      setEditAdv(null);
      await syncData(true);
      showToast("Asesor actualizado");
    } catch(err) {
      showToast(err?.error||"Error al actualizar","error");
    }
  },[editAdv,syncData,showToast]);

  const deleteAdvisor=useCallback(async id=>{
    try {
      await usersAPI.remove(id);
      await syncData(true);
      showToast("Asesor eliminado");
    } catch(err) {
      showToast(err?.error||"Error al eliminar","error");
    }
  },[syncData,showToast]);

  const editing=!!editAdv;
  return (
    <div>
      <AdvisorForm advisor={editAdv||newAdv} editing={editing}
        onChange={(k,v)=>(editing?setEditAdv:setNewAdv)(p=>({...p,[k]:v}))}
        onSave={editing?updateAdvisor:addAdvisor} onCancel={()=>setEditAdv(null)}/>
      <div className={card}>
        <div className="text-[14px] font-semibold mb-3 text-ink">Asesores registrados ({advisors.length})</div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse min-w-[1100px]">
            <thead><tr>{["Nombre","Legajo","Email","Supervisor","L","M","X","J","V","S","D","Hoy",""].map(h=><th key={h} className={tH}>{h}</th>)}</tr></thead>
            <tbody>
              {advisors.length===0?(
                <tr><td colSpan={13} className={tdEmpty}>Sin asesores. Agregá manualmente o cargá desde Configuración.</td></tr>
              ):advisors.map(u=>{
                const loggedIn=activeSessions.some(s=>s.userId===u.id);
                const week=weekly[String(u.dni)]||{};
                return (
                  <tr key={u.id}>
                    <td className={`${tD} font-semibold`}>{u.name}</td>
                    <td className={secondary}>{u.dni}</td>
                    <td className={secondary}>{u.email||<span className="text-faint">—</span>}</td>
                    <td className={secondary}>{u.supervisor||<span className="text-faint">—</span>}</td>
                    {WEEK_DAYS.map(day=><DayCell key={day} ds={week[day]} isToday={day===today}/>)}
                    <td className={tD}><span className={badge(loggedIn?"success":"info")}>{loggedIn?"Logueado":"Offline"}</span></td>
                    <td className={tD}>
                      <div className="flex gap-1.5">
                        <button onClick={()=>setEditAdv({...u})} className={btn("","sm")}>Editar</button>
                        <button onClick={()=>deleteAdvisor(u.id)} className={btn("danger","sm")}>Eliminar</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
