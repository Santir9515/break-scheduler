// Formato interno de una sesión a partir de la respuesta de la API
import { DAYS_ES, todayES } from "./time";

export const mapSession = s => ({
  id:             s.id,
  userId:         s.user_id,
  name:           s.name,
  dni:            s.dni,
  email:          s.email||"",
  startTime:      s.actual_start?.slice(0,5),
  endTime:        s.actual_end?.slice(0,5),
  lunchMins:      s.lunch_mins,
  plannedStart:   s.planned_start?.slice(0,5),
  plannedEnd:     s.planned_end?.slice(0,5),
  loginTime:      s.login_time||s.created_at,
  active:         s.active,
  breakStart:     s.break_start?.slice(0,5)||null,
  breakEnd:       s.break_end?.slice(0,5)||null,
  breakAssigned:  !!s.break_start,
  breakMissed:    !s.break_start&&!!s.break_missed_at, // entró cuando ya había pasado su ventana de almuerzo
  // T12:00 evita que la zona horaria corra la fecha al día anterior
  day:            s.day_date?DAYS_ES[new Date(String(s.day_date).slice(0,10)+"T12:00:00").getDay()]:todayES(),
  supervisorName: s.supervisor_name,
});
