import { useState } from "react";
import { C } from "../../theme";
import { tomorrowISO } from "../../lib/time";
import TodayBreaks from "./TodayBreaks";
import PlannedBreaks from "./PlannedBreaks";

const subTab = active => ({
  padding:"6px 16px",borderRadius:6,border:"none",cursor:"pointer",fontSize:13,
  fontWeight:active?600:400,background:active?C.yellow:"transparent",color:active?C.gray900:C.textSec,
});

export default function BreaksTab({activeSessions,required,onReassign,showToast}) {
  const [view,setView]=useState("today");
  const [plannedDate,setPlannedDate]=useState(tomorrowISO);

  return (
    <div>
      <div style={{display:"flex",gap:8,marginBottom:"1rem",borderBottom:`1px solid ${C.border}`,paddingBottom:8}}>
        {[["today","Hoy"],["planned","Planificación día siguiente"]].map(([t,l])=>(
          <button key={t} onClick={()=>setView(t)} style={subTab(view===t)}>{l}</button>
        ))}
      </div>
      {view==="today"
        ?<TodayBreaks activeSessions={activeSessions} required={required} onReassign={onReassign}/>
        :<PlannedBreaks date={plannedDate} onDateChange={setPlannedDate} showToast={showToast}/>}
    </div>
  );
}
