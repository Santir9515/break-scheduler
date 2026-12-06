import { useState, useCallback } from "react";
import { usersAPI } from "../../api";
import { C, card, btn, inp, tH, tD, badgeStyle } from "../../theme";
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

// Formulario de alta / edición de asesor
function AdvisorForm({advisor,editing,onChange,onSave,onCancel}) {
  return (
    <div style={{...card,marginBottom:"1.5rem"}}>
      <div style={{fontSize:14,fontWeight:600,marginBottom:"1rem",color:C.gray900}}>{editing?"Editar asesor":"Nuevo asesor"}</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:12,marginBottom:12}}>
        {FIELDS.map(({k,l,ph,type="text"})=>(
          <div key={k}>
            <div style={{fontSize:12,color:C.textSec,marginBottom:4,fontWeight:500}}>{l}</div>
            <input type={type} value={advisor[k]||""} onChange={e=>onChange(k,e.target.value)} placeholder={ph} style={inp}/>
          </div>
        ))}
      </div>
      {advisor.startTime&&advisor.endTime&&(
        <div style={{fontSize:12,color:C.textTer,marginBottom:12}}>
          Almuerzo: {lunchFor(advisor.startTime,advisor.endTime)} min (5 min/hora trabajada)
        </div>
      )}
      <div style={{display:"flex",gap:8}}>
        {editing
          ?<><button onClick={onSave} style={btn("yellow")}>Guardar cambios</button><button onClick={onCancel} style={btn()}>Cancelar</button></>
          :<button onClick={onSave} style={btn("yellow")}>Agregar asesor</button>}
      </div>
    </div>
  );
}

// Celda de la semana: hora de entrada, OFF o "?" si no hay jornada cargada
function DayCell({ds,isToday}) {
  return (
    <td style={{...tD,fontSize:10,padding:"6px 4px",textAlign:"center",background:isToday?"rgba(245,200,0,0.08)":undefined}}>
      {!ds?<span style={{color:C.textTer}}>?</span>
        :ds==="OFF"?<span style={{color:C.textTer,fontSize:9}}>OFF</span>
        :<span style={{color:C.text}}>{ds.start.slice(0,5)}</span>}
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
      <div style={card}>
        <div style={{fontSize:14,fontWeight:600,marginBottom:"0.75rem",color:C.gray900}}>Asesores registrados ({advisors.length})</div>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",minWidth:1100}}>
            <thead><tr>{["Nombre","Legajo","Email","Supervisor","L","M","X","J","V","S","D","Hoy",""].map(h=><th key={h} style={tH}>{h}</th>)}</tr></thead>
            <tbody>
              {advisors.length===0?(
                <tr><td colSpan={13} style={{...tD,textAlign:"center",color:C.textTer,padding:"2rem"}}>Sin asesores. Agregá manualmente o cargá desde Configuración.</td></tr>
              ):advisors.map(u=>{
                const loggedIn=activeSessions.some(s=>s.userId===u.id);
                const week=weekly[String(u.dni)]||{};
                return (
                  <tr key={u.id}>
                    <td style={{...tD,fontWeight:600}}>{u.name}</td>
                    <td style={{...tD,fontSize:12,color:C.textSec}}>{u.dni}</td>
                    <td style={{...tD,fontSize:12,color:C.textSec}}>{u.email||<span style={{color:C.textTer}}>—</span>}</td>
                    <td style={{...tD,fontSize:12,color:C.textSec}}>{u.supervisor||<span style={{color:C.textTer}}>—</span>}</td>
                    {WEEK_DAYS.map(day=><DayCell key={day} ds={week[day]} isToday={day===today}/>)}
                    <td style={tD}><span style={badgeStyle(loggedIn?"success":"info")}>{loggedIn?"Logueado":"Offline"}</span></td>
                    <td style={tD}>
                      <div style={{display:"flex",gap:6}}>
                        <button onClick={()=>setEditAdv({...u})} style={{...btn(),fontSize:11}}>Editar</button>
                        <button onClick={()=>deleteAdvisor(u.id)} style={{...btn("danger"),fontSize:11}}>Eliminar</button>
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
