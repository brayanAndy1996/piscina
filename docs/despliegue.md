# Despliegue en un VPS (Ubuntu + systemd + Caddy)

Guía para publicar AquaGestión en un solo servidor: **Caddy** (HTTPS y web estática) → **API de NestJS** (servicio
`systemd`) → **PostgreSQL 16**. Los scripts están en [`deploy/`](../deploy/) y son solo para Linux (el servidor); el
desarrollo en Windows no cambia.

> **Antes de abrir el sistema a usuarios reales:** la historia 027 (límite de peticiones detrás del proxy, variable
> `PROXIES_DE_CONFIANZA`) debe estar unida a `main`. Sin ella, todos los visitantes compartirían un solo contador de
> intentos de ingreso. Hasta entonces, el servidor sirve solo para probar.

## Datos del servidor de este despliegue

- Proveedor: Hostinger KVM 2 (2 núcleos, 8 GB, 100 GB), Campinas (Brasil), Ubuntu 26.04 LTS.
- Sin dominio propio todavía: se usa un nombre `sslip.io` basado en la IP (`189-11-179-9.sslip.io`), que apunta a esa
  IP y permite un certificado HTTPS válido. Con dominio propio, solo se cambia el nombre (ver «Cambiar a un dominio»).
- La cookie de sesión es `Secure` en producción: sin HTTPS nadie podría ingresar. Por eso no se usa la IP a secas.

## 1. Entrar al servidor

1. En hPanel: VPS → Configuración → usuario `root` y contraseña (o la terminal del navegador).
2. Desde Windows, con PowerShell: `ssh root@189.11.179.9`. Para archivos, WinSCP (protocolo SFTP, mismo usuario).
3. No pegues contraseñas, llaves privadas ni el `.env` real en ningún chat.

## 2. Bajar los scripts

Mientras el kit no esté en `main`, se baja de la rama que lo tiene (`RAMA`):

```bash
apt-get update && apt-get install -y git
git clone --branch RAMA https://github.com/brayanandy1996/piscina.git /root/aquagestion-kit
```

## 3. Paso 1: preparar el servidor (una vez)

```bash
bash /root/aquagestion-kit/deploy/instalar-servidor.sh
```

Instala Node 22, PostgreSQL 16, Caddy, firewall (solo 22, 80 y 443), fail2ban, actualizaciones de seguridad y 2 GB de
swap, y crea el usuario del sistema `aquagestion`.

## 4. Paso 2: instalar la aplicación (una vez)

```bash
bash /root/aquagestion-kit/deploy/primera-instalacion.sh 189-11-179-9.sslip.io RAMA
```

Descarga el código en `/opt/aquagestion`, crea la base y el `.env` con **secretos aleatorios** (queda en
`/opt/aquagestion/.env`, permisos 600), compila, aplica las migraciones, activa la API y Caddy, y programa el respaldo
diario. Termina con `GET /api/salud`. Abre `https://189-11-179-9.sslip.io`.

El correo queda apagado (`CORREO_PROVEEDOR=ninguno`, D-37). **No** ejecutes `npm run db:semilla`: crea datos de
desarrollo.

## 5. Crear el superadmin

La contraseña no queda en el historial si se lee con `read -s`:

```bash
cd /opt/aquagestion
read -p "Correo: " SUPERADMIN_CORREO
read -p "Nombre: " SUPERADMIN_NOMBRE
read -s -p "Clave (12 caracteres o más): " SUPERADMIN_CLAVE; echo
export SUPERADMIN_CORREO SUPERADMIN_NOMBRE SUPERADMIN_CLAVE
runuser -u aquagestion --preserve-environment -- npm run plataforma:superadmin
unset SUPERADMIN_CLAVE
```

## 6. Endurecer el SSH (recomendado)

Crea un usuario con llave SSH, comprueba que entras con él y **recién entonces** desactiva la contraseña de `root`
(`PermitRootLogin no`, `PasswordAuthentication no` en `/etc/ssh/sshd_config.d/`). Si se hace antes de probar la
llave, el servidor queda inaccesible (hPanel tiene una consola de rescate).

## Operación diaria

| Qué | Comando |
| --- | --- |
| Actualizar a la última versión | `bash /opt/aquagestion/deploy/actualizar.sh main` |
| Estado / reinicio de la API | `systemctl status aquagestion` · `systemctl restart aquagestion` |
| Registros de la API | `journalctl -u aquagestion -n 100 --no-pager` |
| Registros de Caddy | `tail -n 100 /var/log/caddy/aquagestion.log` |
| Respaldo manual | `/usr/local/sbin/aquagestion-respaldar` |

## Respaldos

- Cada día a las 03:00 (hora de Lima): `/var/backups/aquagestion/db-*.dump` y `archivos-*.tar.gz`, 14 días.
- Hostinger hace además un backup semanal del VPS entero; sirve de red de seguridad, no reemplaza el de la base.
- **Falta una copia fuera del servidor** (si el VPS se pierde, los respaldos locales se pierden con él). Descarga con
  WinSCP la carpeta `/var/backups/aquagestion` cada cierto tiempo hasta definir un destino externo.
- Restaurar (probar en otra base antes): `runuser -u postgres -- pg_restore -d aquagestion --clean --if-exists ARCHIVO.dump`.

## Cambiar a un dominio propio

1. En el DNS del dominio, un registro `A` hacia `189.11.179.9`.
2. En el servidor: `sed -i 's/189-11-179-9.sslip.io/tudominio.pe/' /etc/caddy/Caddyfile && systemctl reload caddy`.
3. Cierra e inicia sesión de nuevo en la web (las cookies son por dominio).

## Pendientes conocidos

- `PROXIES_DE_CONFIANZA` (historia 027): al unirse, agregar `PROXIES_DE_CONFIANZA=loopback` (o el valor que fije su spec)
  al `.env` y reiniciar la API.
- Proveedor de correo real (D-19, D-37): hoy apagado.
- Destino externo de los respaldos.
- Los scripts no se han probado aún en Ubuntu 26.04: la primera ejecución puede necesitar ajustes (repositorios de
  NodeSource, PGDG o Caddy para esa versión).
