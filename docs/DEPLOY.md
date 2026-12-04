# Despliegue en un servidor propio

Requisitos del servidor: Linux (Ubuntu 22.04/24.04 recomendado), **2 GB de RAM** mínimo para ~500 asesores (4 GB cómodo), puertos 80 y 443 abiertos, y un dominio/subdominio con registro DNS **A** apuntando a la IP del servidor.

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

Cada cliente es una fila en `tenants` con su propio `slug` y sus usuarios. Para un cliente más: crear el tenant, su campaña y su supervisor, y construir el frontend con su `VITE_TENANT_SLUG` (un subdominio por cliente). Esa automatización está en la hoja de ruta.

## Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| Caddy no emite certificado | El DNS no apunta al servidor o los puertos 80/443 están cerrados |
| `Definí JWT_SECRET en .env` | Falta una variable obligatoria |
| La API reinicia en bucle | Ver `docker compose logs api` (clave de base de datos, JWT débil) |
| Horarios corridos | Revisar `TZ` en `.env` |
