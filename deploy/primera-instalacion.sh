#!/usr/bin/env bash
# Paso 2 (una sola vez, como root): baja el código, crea la base y el .env, compila, migra y arranca todo.
# Uso: bash primera-instalacion.sh <dominio> [rama]
#   Ejemplo sin dominio propio: bash primera-instalacion.sh 189-11-179-9.sslip.io main
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root."; exit 1; }
DOMINIO="${1:?Falta el dominio. Ejemplo: bash primera-instalacion.sh 189-11-179-9.sslip.io main}"
RAMA="${2:-main}"
REPO="https://github.com/brayanandy1996/piscina.git"
RAIZ=/opt/aquagestion
AQUA() { runuser -u aquagestion -- "$@"; }
PSQL() { runuser -u postgres -- psql -v ON_ERROR_STOP=1 "$@"; }

if [ ! -d "$RAIZ/.git" ]; then
  echo "==> Descargando el código (rama $RAMA)"
  AQUA git clone --branch "$RAMA" "$REPO" "$RAIZ"
fi
DIR_DEPLOY="$RAIZ/deploy"

if [ ! -f "$RAIZ/.env" ]; then
  echo "==> Creando la base de datos y el .env con secretos aleatorios"
  CLAVE_DUENO="$(openssl rand -hex 24)"
  CLAVE_APP="$(openssl rand -hex 24)"   # solo hexadecimal: la API exige ASCII simple
  JWT="$(openssl rand -hex 48)"
  PSQL -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='aquagestion') THEN CREATE ROLE aquagestion LOGIN CREATEDB CREATEROLE PASSWORD '$CLAVE_DUENO'; END IF; END \$\$;"
  PSQL -tc "SELECT 1 FROM pg_database WHERE datname='aquagestion'" | grep -q 1 || PSQL -c "CREATE DATABASE aquagestion OWNER aquagestion"
  install -m 600 -o aquagestion -g aquagestion /dev/null "$RAIZ/.env"
  cat > "$RAIZ/.env" <<ENV
NODE_ENV=production
DATABASE_URL=postgresql://aquagestion:${CLAVE_DUENO}@127.0.0.1:5432/aquagestion
DATABASE_URL_PRUEBAS=postgresql://aquagestion:${CLAVE_DUENO}@127.0.0.1:5432/aquagestion_pruebas
DATABASE_URL_APP=postgresql://aquagestion_app:${CLAVE_APP}@127.0.0.1:5432/aquagestion
JWT_SECRETO=${JWT}
PUERTO_API=3000
ALMACEN_DIRECTORIO=/var/lib/aquagestion/archivos
CORREO_PROVEEDOR=ninguno
TAREAS_PROGRAMADAS=activas
ENV
  chown aquagestion:aquagestion "$RAIZ/.env"; chmod 600 "$RAIZ/.env"
else
  echo "==> Ya existe $RAIZ/.env: no se toca"
fi

echo "==> Instalando dependencias y compilando (tarda unos minutos)"
export HUSKY=0 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
cd "$RAIZ"
AQUA env HUSKY=0 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci
AQUA npm run build

echo "==> Roles de la base y migraciones"
AQUA npm run db:crear
AQUA npm run db:migrar
# Con la base creada, el dueño ya no necesita crear bases ni roles.
PSQL -c "ALTER ROLE aquagestion NOCREATEDB NOCREATEROLE"

echo "==> Caddy, servicio de la API y respaldos"
sed "s/__DOMINIO__/$DOMINIO/" "$DIR_DEPLOY/Caddyfile.plantilla" > /etc/caddy/Caddyfile
install -m 644 "$DIR_DEPLOY/aquagestion.service" /etc/systemd/system/aquagestion.service
install -m 700 "$DIR_DEPLOY/respaldar.sh" /usr/local/sbin/aquagestion-respaldar
# 03:00 hora de Lima = 08:00 UTC
echo "0 8 * * * root /usr/local/sbin/aquagestion-respaldar >> /var/log/aquagestion-respaldo.log 2>&1" > /etc/cron.d/aquagestion-respaldo
systemctl daemon-reload
systemctl enable --now aquagestion
systemctl restart caddy

sleep 4
echo "==> Comprobación"
curl -fsS http://127.0.0.1:3000/api/salud && echo
echo
echo "Listo. Abre https://$DOMINIO (el certificado puede tardar un minuto)."
echo "Siguiente: crear el superadmin (ver docs/despliegue.md)."
