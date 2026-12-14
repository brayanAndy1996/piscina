#!/usr/bin/env bash
# Actualiza el sistema a la última versión de la rama: respaldo, código, compilación, migraciones y reinicio.
# Uso (como root): bash /opt/aquagestion/deploy/actualizar.sh [rama]
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root."; exit 1; }
RAMA="${1:-main}"
RAIZ=/opt/aquagestion
AQUA() { runuser -u aquagestion -- "$@"; }

echo "==> Respaldo previo"
/usr/local/sbin/aquagestion-respaldar
cd "$RAIZ"
echo "==> Bajando la rama $RAMA"
AQUA git fetch origin "$RAMA"
AQUA git checkout "$RAMA"
AQUA git merge --ff-only "origin/$RAMA"
echo "==> Dependencias y compilación"
AQUA env HUSKY=0 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci
AQUA npm run build
echo "==> Migraciones"
AQUA npm run db:migrar
install -m 700 "$RAIZ/deploy/respaldar.sh" /usr/local/sbin/aquagestion-respaldar
install -m 644 "$RAIZ/deploy/aquagestion.service" /etc/systemd/system/aquagestion.service
systemctl daemon-reload
systemctl restart aquagestion
sleep 4
curl -fsS http://127.0.0.1:3000/api/salud && echo
echo "Actualización lista."
