#!/usr/bin/env bash
# Paso 1 (una sola vez, como root): prepara el servidor Ubuntu. Instala Node 22, PostgreSQL 16, Caddy, firewall y fail2ban.
# Uso: bash instalar-servidor.sh
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "==> Actualizando el sistema"
apt-get update -y
apt-get upgrade -y
apt-get install -y curl gnupg ca-certificates lsb-release git ufw fail2ban unattended-upgrades openssl \
  debian-keyring debian-archive-keyring apt-transport-https

echo "==> Zona horaria del servidor: UTC (la aplicación calcula en America/Lima por sí sola)"
timedatectl set-timezone UTC || true

if ! swapon --show | grep -q .; then
  echo "==> Creando 2 GB de swap"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Node.js 22"
if ! command -v node >/dev/null || ! node -v | grep -q '^v22\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "==> PostgreSQL 16 (repositorio oficial PGDG)"
if ! command -v psql >/dev/null || ! ls /usr/lib/postgresql/16 >/dev/null 2>&1; then
  apt-get install -y postgresql-common
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  apt-get install -y postgresql-16
fi
systemctl enable --now postgresql

echo "==> Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> Usuario y carpetas de la aplicación"
id aquagestion >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /opt/aquagestion --shell /usr/sbin/nologin aquagestion
install -d -o aquagestion -g aquagestion -m 755 /opt/aquagestion
install -d -o aquagestion -g aquagestion -m 700 /var/lib/aquagestion /var/lib/aquagestion/archivos
install -d -o root -g root -m 700 /var/backups/aquagestion
install -d -o caddy -g caddy /var/log/caddy

echo "==> Firewall: solo SSH, HTTP y HTTPS"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "==> fail2ban (protege el SSH) y actualizaciones de seguridad automáticas"
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades

echo
echo "Listo el paso 1. Siguiente: bash primera-instalacion.sh <tu-dominio>"
