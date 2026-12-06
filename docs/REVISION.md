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

## Pendiente (hoja de ruta)
- Forzar cambio de contraseña en el primer ingreso de cada asesor.
- Avisar al supervisor de reasignaciones automáticas (hoy solo las genera el cierre manual de sesión).
- Correr las pruebas (`npm test` en backend y frontend, y `npm run test:smoke` contra la API) automáticamente en cada push (CI).
- Alta de nuevos clientes (tenants) desde la app y un subdominio por cliente.
- Generar y versionar `package-lock.json` del frontend (`npm install` en una PC con acceso a cdn.sheetjs.com).
- Las imágenes Docker no se pudieron construir en el entorno donde se armó el repo: la primera ejecución de `docker compose up --build` en el servidor es la verificación final.
