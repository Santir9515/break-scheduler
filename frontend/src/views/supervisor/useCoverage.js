import { useMemo } from "react";
import { todayES, nowMins } from "../../lib/time";
import { computeCoverage, deficitIntervals, excessIntervals, averageCompliance, shiftSuggestions } from "../../lib/coverage";

// Cobertura del día elegido: hoy con las sesiones reales, otros días con las jornadas planificadas
export function useCoverage({activeSessions,advisors,weekly,required,selectedDay}) {
  const isViewingToday=selectedDay===todayES();
  const reqForDay=useMemo(()=>required?.[selectedDay]||{},[required,selectedDay]);

  const rows=useMemo(()=>computeCoverage({activeSessions,advisors,weekly,selectedDay,reqForDay,isViewingToday}),
    [activeSessions,advisors,weekly,selectedDay,reqForDay,isViewingToday]);

  const suggestions=useMemo(()=>isViewingToday?null:shiftSuggestions({rows,advisors,weekly,selectedDay}),
    [isViewingToday,rows,advisors,weekly,selectedDay]);

  const below100=useMemo(()=>deficitIntervals(rows),[rows]);
  const above110=useMemo(()=>excessIntervals(rows),[rows]);
  const avgComp=useMemo(()=>averageCompliance(rows,isViewingToday,nowMins()),[rows,isViewingToday]);
  const chartData=useMemo(()=>rows.filter(d=>d.required>0||d.active>0),[rows]);

  return {isViewingToday,rows,suggestions,below100,above110,avgComp,chartData};
}
