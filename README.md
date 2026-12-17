# Break Scheduler

[![CI](https://github.com/Santir9515/break-scheduler/actions/workflows/ci.yml/badge.svg)](https://github.com/Santir9515/break-scheduler/actions/workflows/ci.yml)

Asignación automática de breaks (almuerzos) para call centers, optimizando el cumplimiento por intervalo de 30 minutos contra el requerido del cliente.

Una sola instalación atiende a **varios clientes** (organizaciones), cada uno con sus usuarios, jornadas, requerido y logo, en su propio subdominio (`<cliente>.tudominio.com`). Desde el panel de la plataforma (`admin.tudominio.com`) se dan de alta, se desactivan y se borran.

- **Requerido** = cantidad de asesores necesarios por intervalo. Nunca se baja del 100%.
- Hasta **110%** el cliente lo paga; por encima se sugieren desconexiones (`activos − ceil(requerido × 1.1)`).
- Almuerzo = 5 min por hora trabajada, con 90 min de margen al inicio y al final del turno.
- Vista **supervisor** (dashboard, sesiones, asesores, breaks, alertas de reasignación en vivo y guardadas, análisis CMS) y vista **asesor** (su jornada y su break).
- **Panel de la plataforma**: clientes (alta, logo, activación, borrado) y sus administradores.

## Stack (todo open source)

| Capa | Tecnología |
|---|---|
| Frontend | React 18 + Vite + Tailwind CSS v4 + Recharts, instalable como app (PWA). Paleta de colores en `frontend/src/index.css`; clases compartidas en `frontend/src/theme.js` |
| Backend | Node 20, Express, Socket.io, `pg` |
| Base de datos | PostgreSQL 16 |
| Proxy / HTTPS | Caddy 2 (certificados Let's Encrypt automáticos) |
| Contenedores | Docker Compose |

```
backend/    API, migraciones, job de asignación, pruebas
frontend/   App React (Vite), PWA, Dockerfile + Caddyfile
docs/       Revisión de código y guía de despliegue
scripts/    backup.sh
```

## Probar en tu PC (desarrollo)

Requisitos: Node 20+ y Docker (solo para PostgreSQL).

```bash
# 1) Base de datos
docker run -d --name bsched-db -p 5432:5432 -e POSTGRES_DB=breakscheduler \
  -e POSTGRES_USER=bsched -e POSTGRES_PASSWORD=dev postgres:16-alpine

# 2) Backend
cd backend && npm install
cp .env.example .env     # DB_HOST=localhost, DB_PASSWORD=dev, NODE_ENV=development,
                         # BOOTSTRAP_ADMIN_PASSWORD=<tu clave>, FRONTEND_URL=http://localhost:5173
                         # (opcional) PLATFORM_ADMIN_PASSWORD=<clave de 10+> para el panel de plataforma
node scripts/migrate.js  # crea tablas, el primer cliente con su supervisor y el administrador de plataforma
npm run dev

# 3) Frontend (otra terminal)
cd frontend && npm install
cp .env.example .env     # VITE_API_URL=http://localhost:3001 (entra al cliente BOOTSTRAP_TENANT_SLUG)
npm run dev              # http://localhost:5173
```

## Producción

Ver [`docs/DEPLOY.md`](docs/DEPLOY.md). Resumen:

```bash
cp .env.example .env     # completar (dominio, claves)
docker compose up -d --build
```

## Pruebas

- **Backend, unitarias** (algoritmo de breaks, horarios, cierre de sesiones, contraseñas, dominios y tokens; no necesitan base): `cd backend && npm ci && npm test`
- **Backend, de punta a punta** (contra una API levantada **sobre una base descartable**: crea y borra datos): `cd backend && BASE=http://localhost:3001 SLUG=<slug> ADMIN_PWD=<clave> PLATFORM_PWD=<clave del panel> npm run test:smoke`
  - La API tiene que arrancar con `LOGIN_RATE_LIMIT` alto (por ejemplo 200): la prueba hace muchos logins desde la misma IP.
  - ~140 verificaciones: autenticación y primer ingreso, permisos, carga masiva, planificación, sesiones, asignación y reasignación (con el aviso por socket y guardado), clientes, subdominios, logos y administradores de plataforma. Sin `PLATFORM_PWD` se saltea la parte de plataforma.
- **Frontend** (no necesita backend; la API se simula): `cd frontend && npm ci && npm test`
  - `npm run test:watch` las vuelve a correr al guardar.
  - Usa Vitest + Testing Library sobre jsdom. Las pruebas están junto al código (`*.test.js[x]`); los datos y la API simulada, en `src/test/`.
- **CI** (GitHub Actions, `.github/workflows/ci.yml`): en cada push a `main` y en cada pull request corre todo lo anterior (la prueba de punta a punta, contra una base PostgreSQL descartable), el build del frontend y la construcción de las dos imágenes Docker.
  - Cubren la lógica (horarios, cobertura, importadores de Excel, análisis CMS) y las pantallas: login, confirmación de jornada, vista del asesor y del supervisor (dashboard, sesiones, asesores, breaks, alertas, CMS y carga de archivos).

## Cómo cargar datos

0. **Cliente** (solo para un cliente nuevo) — en el panel de la plataforma: alta, logo y su primer supervisor.
1. **Requerido** del cliente (Excel) — pestaña Configuración.
2. **Jornadas** (Excel con una hoja por día: nombre, entrada, salida, legajo, contraseña, email, supervisor) — pestaña Asesores.
3. Los asesores entran con su legajo; la primera vez cambian la contraseña inicial por una propia. Después confirman la jornada y el sistema asigna el break a los 30 min (o lo confirma si ya estaba planificado para ese día).

## Seguridad

- Sin credenciales por defecto: el primer supervisor se crea desde `BOOTSTRAP_*` en `.env`.
- Cambio de contraseña obligatorio cuando la puso otra persona (carga masiva, alta manual o blanqueo de un supervisor). Hasta cambiarla, el servidor solo acepta el cambio (403 `PASSWORD_CHANGE_REQUIRED` en el resto). La nueva: mínimo 6 caracteres, distinta de la actual y del legajo.
- JWT de 12 h, Socket.io autenticado, CORS restringido al dominio y sus subdominios, límite de intentos de login por IP (`LOGIN_RATE_LIMIT`), `helmet`.
- Todas las consultas filtran por organización (`tenant_id`). Cada cliente entra por su subdominio (`<slug>.dominio`), que decide el servidor; el panel de la plataforma (`admin.dominio`) usa otro tipo de token, que no sirve dentro de un cliente. Un cliente desactivado queda afuera aunque tenga sesiones abiertas, igual que un usuario dado de baja o cuya contraseña cambió o fue blanqueada.
- Certificados de subdominios bajo demanda, solo para clientes activos (Caddy consulta a la API antes de pedirlos).
- `.env` nunca se sube al repositorio.

## Licencia

Software propietario. Todos los derechos reservados. Repositorio privado.
