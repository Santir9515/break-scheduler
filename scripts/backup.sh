#!/usr/bin/env sh
# Backup diario de PostgreSQL. Cron sugerido:  0 3 * * *  /ruta/break-scheduler/scripts/backup.sh
set -e
cd "$(dirname "$0")/.."
mkdir -p backups
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "backups/bsched_$(date +%F_%H%M).sql.gz"
# conservar los últimos 14
ls -1t backups/bsched_*.sql.gz | tail -n +15 | xargs -r rm --
echo "Backup OK"
