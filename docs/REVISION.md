# Revisión de código — 4 dic 2026

Alcance: `break-scheduler.jsx` (frontend, 2189 líneas, versión de la PC de Santiago) y backend (reconstruido, ya que no existía en la carpeta del proyecto).

## Lo que estaba bien
- Reglas de hooks de React limpias (`useSort`, `PlannedBreakRow` extraído).
- Lógica de negocio consistente (buffer de 90 min, almuerzo 5 min/hora, tope 110%, nunca < 100%).
- Parseo del Excel de jornadas robusto (tildes, días en inglés, francos).

## Problemas encontrados y estado

| # | Problema | Gravedad | Estado |
|---|---|---|---|
| 1 | `admin / admin123` en `localStorage` y login que comparaba contraseñas en texto plano en el navegador; leyenda con la clave en la pantalla de login | Crítico | **Corregido** — sin fallback local; primer supervisor desde `.env` |
| 2 | Alertas "Gmail" llamaban a `api.anthropic.com` desde el navegador, sin clave | Crítico | **Corregido** — abre el correo del supervisor (`mailto`) |
| 3 | "Hoy" calculado con `CURRENT_DATE` del servidor (UTC) → después de las 21:00 los turnos caían en el día siguiente; `new Date('YYYY-MM-DD')` daba el día anterior | Crítico | **Corregido** — todo el backend usa la zona `TZ`; fechas como texto; frontend con `T12:00` |
| 4 | Algoritmo y estado duplicados en frontend (`localStorage`) y backend; doble asignación posible | Crítico | **Corregido** — una sola fuente (servidor), asignación con bloqueo por tenant e idempotente |
| 5 | `logout` del asesor llamaba a un endpoint solo de supervisores (403 silencioso) → sesiones que quedaban abiertas | Alto | **Corregido** — el asesor cierra la suya; el servidor cierra sesiones vencidas |
| 6 | Un asesor podía asignar/reasignar el break de otro; endpoints de jornadas sin chequeo de organización | Alto | **Corregido** |
| 7 | Socket.io sin autenticación: cualquiera podía unirse a la sala de un tenant | Alto | **Corregido** — JWT en el handshake |
| 8 | Supervisor consultaba 4 endpoints pesados cada 10 s | Alto | **Corregido** — 10 s solo sesiones; el resto 1 vez por minuto |
| 9 | SheetJS 0.18.5 por CDN (vulnerable y dependiente de internet) | Alto | **Corregido** — SheetJS 0.20.3 instalado por npm |
| 10 | `</div>` duplicado en la pestaña Breaks: el archivo **no compilaba** | Alto | **Corregido** |
| 11 | `C.warningLight` inexistente; logo VN invertido a cuadrado blanco; `claro-logo.png` era un JPEG | Medio | **Corregido** |
| 12 | CORS abierto, secretos por defecto, nodemon en producción, sin rate limit | Medio | **Corregido** — CORS por dominio, secretos obligatorios, Dockerfile de producción, `helmet` y límites |
| 13 | Análisis de logueos usaba datos del navegador y `startTime` inexistente | Medio | **Corregido** — usa usuarios y jornadas del servidor |
| 14 | Carga masiva: una consulta por fila, bcrypt por asesor | Medio | **Corregido** — `unnest` en una consulta; hash único por contraseña repetida |

## Funciones nuevas
- Confirmación automática del break planificado si el asesor entra con la jornada planificada.
- Cierre automático de sesiones vencidas y reasignación de breaks pendientes cuando alguien se va.
- App instalable (PWA).
- Cambio de contraseña obligatorio en el primer ingreso (y después de un blanqueo), exigido también por el servidor.
- Aviso al supervisor (en vivo y en Alertas) de toda reasignación de breaks: cierre del asesor, de otro supervisor o automático por sesión vencida.
- Varios clientes en una instalación: panel de plataforma (`admin.<dominio>`) para dar de alta y desactivar clientes, un subdominio por cliente y certificados HTTPS bajo demanda.
- Panel de plataforma: cambio de la propia contraseña, alta, blanqueo y baja de administradores; los tokens anteriores a un cambio de contraseña dejan de servir.
- Las sesiones abiertas de un usuario se cortan enseguida si cambia su contraseña, se la blanquean o lo dan de baja (antes seguían sirviendo hasta vencer, 12 h).
- Marca por cliente: cada organización sube su logo desde el panel (sin logo se muestra su nombre); ya no hay logos fijos.
- "Mi contraseña" para supervisores y asesores: cambian su contraseña cuando quieren, sin perder la vista ni la jornada; las sesiones en otros dispositivos se cierran.
- Borrar un cliente desde el panel (con todos sus datos): solo si está desactivado, nunca el original, y escribiendo su identificador para confirmar.
- Prueba de punta a punta del aviso de reasignaciones por el socket: llega al supervisor del cliente, no al asesor ni a otros clientes (escenario determinístico; se saltea después de las 18:00, cuando el turno de prueba cruzaría la medianoche).
- Reasignación en turnos nocturnos: "¿el break ya empezó?" se mide sobre la línea de tiempo del turno (antes, a las 23:00 un break a la 01:30 parecía pasado y no se reasignaba; y después de medianoche se podía reasignar uno ya tomado).
- README al día: plataforma para varios clientes, panel, pruebas y seguridad.
- Turnos que cruzan días: el algoritmo mide todo en una línea de tiempo continua; cuenta las sesiones de ayer, hoy y mañana (el nocturno de ayer cubre la madrugada de hoy; uno de hoy 22–06 ya no parece presente a las 05:00 de hoy) y después de medianoche usa el requerido del día siguiente.
- Pruebas en el navegador (datos inventados): ya no se asignan breaks en el pasado (si entró cuando ya pasó su ventana de almuerzo, la sesión queda "sin horario posible" y el supervisor recibe un aviso); "Finalizar" pide confirmación; los logos se ven aunque la API esté en otro puerto o subdominio.
- Planificación con turnos nocturnos: `planDay` usa la misma línea de tiempo continua que los breaks del día. El nocturno de la noche anterior (por ejemplo 22–06) cubre la madrugada del plan, con el break que ya tenga planificado; las jornadas del día siguiente cuentan después de medianoche, y lo posterior a medianoche se compara con el requerido del día siguiente.
- Avisos al supervisor guardados en el servidor: las reasignaciones y los "sin horario de break" quedan en la tabla `alerts` (30 días) y se cargan al entrar, así se ven aunque no se tuviera la pantalla abierta. La pestaña muestra "Alertas (n)" con los que ese supervisor todavía no vio, y se marcan vistos al abrirla. Ya no se guardan en el navegador.
- Reparto equitativo de breaks (pedido tras la simulación con datos reales, donde se amontonaban 20 o más en el mismo horario): entre los horarios que no dejan faltante, cada break va al de mayor margen (trabajando − requerido en el peor intervalo que toca) y, si empatan, al que tiene menos breaks; recién después, el más temprano. Vale para la planificación, la asignación al entrar y la reasignación.

- Asignación y reasignación que anticipan a los que todavía no entraron (hallado al emular los logueos reales del miércoles 16/12): al asignar o reasignar en vivo solo se contaba a los logueados, así que cada vez que terminaba un turno los intervalos siguientes parecían vacíos y los breaks se corrían al primer horario posible (ese día habría movido 67 breaks y dejado 10 intervalos debajo del requerido). Ahora también cuentan las jornadas de la semana tipo que todavía no empezaron, con su break planificado; el que pasó su hora de entrada sin loguearse se toma como ausente. Al reasignar, un break solo cambia si el horario nuevo es estrictamente mejor. Con los datos de ese día queda en el óptimo: solo de 22:00 a 23:30, donde ya había menos logueados que el requerido, no se llega al 100%. Detalle en `docs/ANALISIS-2026-12-16.md`; para emular otros días: `backend/scripts/emular-jornada.js`.

- Pulido del plan del día (`planBreaks`, hallado al emular una semana de logueos reales): después de la pasada en orden de entrada, cada uno vuelve a elegir viendo a todos y cambia solo si mejora estrictamente, hasta que nadie cambia (máximo 10 pasadas). La pasada única no veía a los que venían después, por ejemplo alguien con un solo horario posible. En la semana, el faltante total baja de 72 a 46 personas (los breaks que se tomaron dejaron 58). Detalle en `docs/ANALISIS-SEMANA.md`.

- Cupos de cobertura para el supervisor (banda del cliente: sin penalidad entre 90% y 110%, objetivo 100%):
  - **Panel "Próximas 2 horas" en el dashboard de hoy.** Muestra el intervalo actual y los que empiezan en las 2 horas siguientes, con los asesores proyectados: los logueados con sus breaks y los que todavía no entraron. El que pasó su hora de entrada sin loguearse deja de contar.
  - **Cupos:** debajo del 100%, cuántos asesores faltan (y cuántos para salir de la penalidad del 90%); encima del 110%, cuántos se pueden pasar a auxiliar (el mínimo para no penalizar y el máximo sin bajar del 100%).
  - **Avisos:** el job lo recalcula cada minuto y lo manda por el socket. Lo que queda fuera de rango genera un aviso guardado, que llega como toast y queda en Alertas. Se avisa la primera vez, cuando cambia de déficit a exceso (o al revés) o cuando empeora.
  - **Ruta:** `GET /api/coverage/upcoming`, solo para supervisores.
  - **Corrección:** las desconexiones sugeridas redondeaban el 110% hacia arriba (con requerido 55 permitían 61, que es 110,9% y penaliza). Ahora se redondea hacia abajo.
- Estimación del break de los que todavía no entraron (pruebas de la semana del 11 al 17/12 con la banda del cliente):
  - **Antes:** al asignar y reasignar en vivo se contaba trabajando todo el turno a los que todavía no entraron, y los breaks de los que ya estaban se amontonaban donde después faltaba gente.
  - **Ahora:** se les estima un break (`estimateBreaks`). Se usa al asignar, al reasignar y en el panel "Próximas 2 horas".
  - **Límite a los movimientos:** al reasignar no se mueve un break que empieza en menos de 2 horas (`REASSIGN_LEAD_MINS`).
  - **Resultado de la semana** (break a los 30 min de entrar, contra el plan manual): faltante 56 contra 58, intervalos encima del 110% 217 contra 220, y 48 breaks movidos.
  - **Prueba de punta a punta:** el escenario del socket ahora empieza en la próxima media hora.
  - Detalle en `docs/PRUEBAS-ALGORITMO.md`.
- CI con GitHub Actions: pruebas de backend y frontend, prueba de punta a punta e imágenes Docker en cada push.

## Pendiente (hoja de ruta)
- Supervisor en el celular (menor): se puede usar, pero la barra de pestañas y las tablas se desplazan de costado. Los supervisores trabajan en computadora; mejorar solo si hace falta.
