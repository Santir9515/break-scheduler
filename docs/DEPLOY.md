# Despliegue en un servidor propio

Requisitos del servidor: Linux (Ubuntu 22.04/24.04 recomendado), **2 GB de RAM** mínimo para ~500 asesores (4 GB cómodo), puertos 80 y 443 abiertos, y un dominio con dos registros DNS **A** apuntando a la IP del servidor: el dominio (`breaks.tudominio.com`) y su comodín (`*.breaks.tudominio.com`), para los subdominios de cada cliente y el panel.

## 1. Instalar Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # cerrar y abrir sesión
```

## 2. Traer el código

```bash
git clone https://github.com/<usuario>/break-scheduler.git
cd break-scheduler
cp .env.example .env
nano .env
```

Completar en `.env`:

| Variable | Qué poner |
|---|---|
| `SITE_ADDRESS` | `breaks.tudominio.com` (el DNS ya debe apuntar al servidor) |
| `DB_PASSWORD` | una clave larga |
| `JWT_SECRET` | `openssl rand -hex 48` |
| `BOOTSTRAP_TENANT_SLUG` / `NAME` | identificador y nombre de la organización (ej. `claro` / `Claro Argentina`) |
| `BOOTSTRAP_ADMIN_PASSWORD` | clave del primer supervisor (usuario `admin`) |
| `PLATFORM_ADMIN_PASSWORD` | clave del administrador de la plataforma (usuario `admin` en `admin.breaks.tudominio.com`), mínimo 10 caracteres. Vacío = sin panel de clientes |

## 3. Levantar

```bash
docker compose up -d --build
docker compose logs -f api     # debe mostrar migraciones y "Break Scheduler API en :3001"
```

Abrir `https://breaks.tudominio.com`. Caddy emite el certificado solo en el primer acceso.

> El usuario se crea **solo cuando la base está vacía**. Cambiar `BOOTSTRAP_ADMIN_PASSWORD` después no modifica una clave existente: se cambia desde la pestaña Asesores / base de datos.

## 4. Actualizar a una versión nueva

```bash
git pull
docker compose up -d --build   # las migraciones corren solas al arrancar la API
```

## 5. Backups

```bash
./scripts/backup.sh            # genera backups/bsched_FECHA.sql.gz (conserva 14)
# cron diario: 0 3 * * * /ruta/break-scheduler/scripts/backup.sh
```

Restaurar:

```bash
gunzip -c backups/bsched_XXXX.sql.gz | docker compose exec -T db psql -U bsched breakscheduler
```

Copiar los backups **fuera del servidor** (otro equipo o almacenamiento).

## 6. Instalar como app

La web es una PWA. En Chrome/Edge (PC) o Chrome/Safari (celular), abrir la URL y elegir **Instalar aplicación** / **Agregar a pantalla de inicio**. Funciona con HTTPS (Caddy ya lo resuelve).

## Varios clientes (multi-organización)

Cada cliente tiene su subdominio y sus propios usuarios, jornadas y breaks; una misma instalación los atiende a todos.

| Dirección | Qué es |
|---|---|
| `breaks.tudominio.com` | el cliente original (`BOOTSTRAP_TENANT_SLUG`), como siempre |
| `<slug>.breaks.tudominio.com` | cada cliente nuevo |
| `admin.breaks.tudominio.com` | panel de la plataforma: alta, listado y activación de clientes |

**Alta de un cliente:** entrar al panel con `PLATFORM_ADMIN_USER` / `PLATFORM_ADMIN_PASSWORD`, completar nombre, identificador (será el subdominio), legajo y contraseña inicial del supervisor. El supervisor entra por su subdominio y en el primer ingreso elige su propia contraseña; después carga asesores y requerido como siempre.

**Logo de cada cliente:** en la tabla de clientes del panel, **Subir logo** (PNG, JPEG o WebP, hasta 500 KB; un logo horizontal de unos 300 × 100 px se ve bien). Se muestra en el login, el cambio de contraseña y el encabezado de ese cliente. Sin logo se muestra su nombre. Se guarda en la base, así que viaja con los backups. Los logos que usaba la versión anterior (Claro y VN Global) están en `docs/logos/` para subir el que corresponda.

**Certificados:** Caddy saca el de cada subdominio la primera vez que alguien entra (tarda unos segundos), y solo si la API confirma que es un cliente activo o el panel. No hace falta tocar el DNS por cada cliente: alcanza con el comodín.

**Desactivar un cliente:** desde el panel. Sus usuarios quedan afuera enseguida (aunque tuvieran la sesión abierta), se cierran sus sesiones de trabajo y su subdominio deja de obtener certificados nuevos. Los datos se conservan y se puede volver a activar.

**Borrar un cliente:** solo un cliente desactivado, y nunca el original. Se pide escribir su identificador para confirmar. Borra **todos** sus datos (usuarios, jornadas, requerido, sesiones, breaks) y no se puede deshacer salvo restaurando un backup: hacé uno antes (`./scripts/backup.sh`).

**Administradores de la plataforma:** el primero se crea desde el `.env` **solo si no hay ninguno** (cambiar `PLATFORM_ADMIN_PASSWORD` después no modifica la clave existente). Desde el panel, cada uno cambia su propia contraseña con **Mi contraseña** (mínimo 10 caracteres) y en la pestaña **Administradores** se dan de alta otros, se blanquean sus contraseñas o se desactivan. Los nuevos y los blanqueados eligen su contraseña al entrar. Nadie puede desactivarse a sí mismo, así que siempre queda al menos uno activo. Un cambio, un blanqueo o una baja cierran enseguida las sesiones abiertas de esa cuenta.

## Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| Caddy no emite certificado | El DNS no apunta al servidor o los puertos 80/443 están cerrados |
| Un subdominio de cliente no abre (error de certificado) | Falta el registro comodín `*.dominio`, o el cliente no existe / está inactivo en el panel |
| "Organización no encontrada" | El subdominio no corresponde a un cliente activo |
| `Definí JWT_SECRET en .env` | Falta una variable obligatoria |
| La API reinicia en bucle | Ver `docker compose logs api` (clave de base de datos, JWT débil) |
| Horarios corridos | Revisar `TZ` en `.env` |
| "Demasiados intentos" al entrar en el cambio de turno | Todos los puestos salen por la misma IP: subir `LOGIN_RATE_LIMIT` en `.env` (intentos por IP cada 15 min) |
