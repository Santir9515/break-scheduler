import { C } from "../theme";

export default function Toast({msg,type="success"}) {
  const bg=type==="error"?C.dangerBg:type==="warning"?C.warningBg:C.successBg;
  const color=type==="error"?C.danger:type==="warning"?C.warning:C.success;
  const border=type==="error"?C.dangerBorder:type==="warning"?C.warningBorder:C.successBorder;
  return (
    <div style={{position:"fixed",top:16,right:16,zIndex:9999,background:bg,color,border:`1px solid ${border}`,borderRadius:8,padding:"12px 18px",fontSize:13,maxWidth:340,boxShadow:"0 4px 12px rgba(0,0,0,0.12)",fontWeight:500}}>
      {msg}
    </div>
  );
}
