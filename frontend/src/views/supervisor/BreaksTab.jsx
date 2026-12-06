import { useState } from "react";
import { tomorrowISO } from "../../lib/time";
import TodayBreaks from "./TodayBreaks";
import PlannedBreaks from "./PlannedBreaks";

const subTab = active =>
  `py-1.5 px-4 rounded-md cursor-pointer text-[13px] ${active?"font-semibold bg-yellow text-ink":"font-normal bg-transparent text-muted"}`;

export default function BreaksTab({activeSessions,required,onReassign,showToast}) {
  const [view,setView]=useState("today");
  const [plannedDate,setPlannedDate]=useState(tomorrowISO);

  return (
    <div>
      <div className="flex gap-2 mb-4 border-b border-line pb-2">
        {[["today","Hoy"],["planned","Planificación día siguiente"]].map(([t,l])=>(
          <button key={t} onClick={()=>setView(t)} className={subTab(view===t)}>{l}</button>
        ))}
      </div>
      {view==="today"
        ?<TodayBreaks activeSessions={activeSessions} required={required} onReassign={onReassign}/>
        :<PlannedBreaks date={plannedDate} onDateChange={setPlannedDate} showToast={showToast}/>}
    </div>
  );
}
