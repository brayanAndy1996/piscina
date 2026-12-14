#!/usr/bin/env bash
# Respaldo diario: base de datos (formato custom de pg_dump) y archivos subidos. Conserva 14 días.
# Se instala como /usr/local/sbin/aquagestion-respaldar y corre por cron. También se puede ejecutar a mano.
set -euo pipefail
DESTINO=/var/backups/aquagestion
SELLO="$(date +%Y%m%d-%H%M%S)"
umask 077
runuser -u postgres -- pg_dump -Fc aquagestion > "$DESTINO/db-$SELLO.dump"
tar -czf "$DESTINO/archivos-$SELLO.tar.gz" -C /var/lib/aquagestion archivos
find "$DESTINO" -type f \( -name 'db-*.dump' -o -name 'archivos-*.tar.gz' \) -mtime +14 -delete
echo "$(date -Is) respaldo $SELLO listo ($(du -sh "$DESTINO" | cut -f1) en total)"
