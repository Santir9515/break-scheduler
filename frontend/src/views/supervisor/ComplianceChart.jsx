import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from "recharts";
import { C, complianceColor } from "../../theme";

// Detalle de un intervalo al pasar el mouse
function CTooltip({active,payload,showPlanned}) {
  if (!active||!payload?.length) return null;
  const d=payload[0]?.payload;
  return (
    <div style={{background:C.white,border:`1px solid ${C.border}`,borderRadius:8,padding:"10px 14px",fontSize:12,boxShadow:"0 4px 12px rgba(0,0,0,0.1)"}}>
      <div style={{fontWeight:600,marginBottom:6,color:C.gray900}}>{d?.interval}</div>
      <div style={{color:C.textSec,marginBottom:4}}>Requeridos: {d?.required}</div>
      {showPlanned?(
        <>
          <div style={{display:"flex",justifyContent:"space-between",gap:16,marginBottom:2}}>
            <span style={{color:C.textSec}}>Logueados: {d?.real}</span>
            {d?.compReal!=null&&<span style={{fontWeight:600,color:complianceColor(d.compReal)}}>{d.compReal}%</span>}
          </div>
          <div style={{display:"flex",justifyContent:"space-between",gap:16}}>
            <span style={{color:C.textTer}}>Planificados: {d?.planned}</span>
            {d?.compPlan!=null&&<span style={{color:C.textTer}}>{d.compPlan}%</span>}
          </div>
        </>
      ):(
        <>
          <div style={{color:C.textSec,marginBottom:2}}>Activos: {d?.active}</div>
          {d?.compliance!=null&&<div style={{fontWeight:600,color:complianceColor(d.compliance)}}>Cumplimiento: {d.compliance}%</div>}
        </>
      )}
    </div>
  );
}

const LegendLine = ({color,width,dash,children}) => (
  <span style={{display:"flex",alignItems:"center",gap:6}}>
    <svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke={color} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round"/></svg>
    {children}
  </span>
);

// Curva de cumplimiento (%). showPlanned: hoy, con jornadas cargadas, suma la curva planificada punteada.
export default function ComplianceChart({data,isViewingToday,showPlanned}) {
  return (
    <>
      {showPlanned&&(
        <div style={{display:"flex",gap:20,marginBottom:8,fontSize:11,color:C.textSec}}>
          <LegendLine color={C.yellowDark} width="2.5">Logueados ahora</LegendLine>
          <LegendLine color={C.gray300} width="2" dash="4 3">Planificados</LegendLine>
        </div>
      )}
      <ResponsiveContainer width="100%" height={280}>
        <AreaChart data={data} margin={{top:8,right:16,left:0,bottom:0}}>
          <defs>
            <linearGradient id="gradReal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={C.yellow} stopOpacity={0.35}/>
              <stop offset="100%" stopColor={C.yellow} stopOpacity={0}/>
            </linearGradient>
            <linearGradient id="gradPlan" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={C.gray500} stopOpacity={showPlanned?0.12:0}/>
              <stop offset="100%" stopColor={C.gray500} stopOpacity={0}/>
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="2 4" stroke={C.border}/>
          <XAxis dataKey="interval" tick={{fontSize:10,fill:C.textSec}} interval={5}/>
          <YAxis tick={{fontSize:10,fill:C.textSec}} tickFormatter={v=>`${v}%`} domain={[0,"auto"]}/>
          <Tooltip content={<CTooltip showPlanned={showPlanned}/>}/>
          <ReferenceLine y={100} stroke={C.success} strokeDasharray="4 3" strokeWidth={1.5} label={{value:"100%",fill:C.success,fontSize:10,position:"insideTopRight"}}/>
          <ReferenceLine y={110} stroke={C.warning} strokeDasharray="4 3" strokeWidth={1.5} label={{value:"110%",fill:C.warning,fontSize:10,position:"insideTopRight"}}/>
          <Area type="monotone" dataKey="compPlan" stroke={showPlanned?C.gray300:"transparent"} fill="url(#gradPlan)"
            strokeWidth={1.5} strokeDasharray="4 3" dot={false} name="Planificado"/>
          <Area type="monotone" dataKey={isViewingToday?"compReal":"compliance"} stroke={C.yellowDark} fill="url(#gradReal)"
            strokeWidth={2} dot={false} name="Logueados"/>
        </AreaChart>
      </ResponsiveContainer>
    </>
  );
}
