import { useState, useCallback } from "react";

// Aviso temporal: devuelve [toast, showToast(msg, type)]; type = "success" | "error" | "warning"
export function useToast(durationMs=3500) {
  const [toast,setToast]=useState(null);
  const showToast=useCallback((msg,type="success")=>{
    setToast({msg,type});
    setTimeout(()=>setToast(null),durationMs);
  },[durationMs]);
  return [toast,showToast];
}
