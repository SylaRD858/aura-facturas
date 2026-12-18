#!/bin/bash
# Instala Aura Facturas en una maquina que ya tiene Node y Caddy (la de AuraSport).
# No toca las otras apps: crea su propio usuario, servicio, puerto y sitio en Caddy.
# Uso: curl -fsSL https://raw.githubusercontent.com/SylaRD858/aura-facturas/main/deploy/instalar.sh | sudo bash
# Solo caracteres ASCII en este archivo.
set -euo pipefail
REPO=https://github.com/SylaRD858/aura-facturas.git
DIR=/opt/aura-facturas
DATA=/var/lib/aura-facturas
PORT="${AURA_FACTURAS_PORT:-3500}"
ENVF=/etc/aura-facturas.env

for x in node caddy git; do command -v $x >/dev/null || { echo "Falta $x en esta maquina"; exit 1; }; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' || { echo "Node es viejo; hace falta 22.13 o mas nuevo"; exit 1; }
if ss -ltn | grep -q ":$PORT " && ! systemctl is-active --quiet aura-facturas; then echo "El puerto $PORT esta ocupado por otra app"; exit 1; fi

# 1) Usuario y codigo
id aura-facturas >/dev/null 2>&1 || useradd -r -m -d $DATA -s /usr/sbin/nologin aura-facturas
[ -d $DIR/.git ] || git clone -q --depth 1 "$REPO" $DIR
git config --system --get-all safe.directory | grep -qx $DIR || git config --system --add safe.directory $DIR
chown -R aura-facturas:aura-facturas $DATA $DIR
chmod 700 $DATA

# 2) Codigo para crear la clave la primera vez
if [ ! -f $ENVF ]; then ( umask 077; echo "CODIGO_INICIAL=$(shuf -i 10000000-99999999 -n 1)" > $ENVF ); fi

# 3) Servicio propio, con limite de memoria y prioridad baja
cat > /etc/systemd/system/aura-facturas.service <<EOF
[Unit]
Description=Aura Facturas
After=network.target
[Service]
User=aura-facturas
WorkingDirectory=$DIR
EnvironmentFile=$ENVF
Environment=PORT=$PORT DATA_DIR=$DATA TRUST_PROXY=1 NODE_ENV=production TZ=America/Santo_Domingo
ExecStart=$(command -v node) --disable-warning=ExperimentalWarning --max-old-space-size=140 src/server.js
Restart=always
RestartSec=3
MemoryMax=240M
CPUWeight=40
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA
[Install]
WantedBy=multi-user.target
EOF

# 4) Actualizacion desde GitHub cada 5 minutos y respaldo diario (se guardan 14)
cat > /usr/local/bin/aura-facturas-actualizar <<'EOF'
#!/bin/bash
cd /opt/aura-facturas || exit 1
ANTES=$(git rev-parse HEAD)
sudo -u aura-facturas git fetch -q --depth 1 origin main && sudo -u aura-facturas git reset -q --hard origin/main
[ "$ANTES" = "$(git rev-parse HEAD)" ] || systemctl restart aura-facturas
EOF
cat > /usr/local/bin/aura-facturas-respaldo <<'EOF'
#!/bin/bash
cd /var/lib/aura-facturas || exit 1
[ -f facturas.db ] || exit 0
mkdir -p respaldos
F=respaldos/facturas-$(date +%Y%m%d).db
rm -f "$F" "$F.gz"
node --disable-warning=ExperimentalWarning -e 'const {DatabaseSync}=require("node:sqlite");new DatabaseSync("facturas.db").prepare("VACUUM INTO ?").run(process.argv[1])' "$F" && gzip "$F"
ls -1t respaldos/*.gz | tail -n +15 | xargs -r rm -f
EOF
chmod 755 /usr/local/bin/aura-facturas-actualizar /usr/local/bin/aura-facturas-respaldo
printf '[Unit]\nDescription=Actualizar Aura Facturas\n[Service]\nType=oneshot\nExecStart=/usr/local/bin/aura-facturas-actualizar\n' > /etc/systemd/system/aura-facturas-actualizar.service
printf '[Unit]\nDescription=Revisar cambios de Aura Facturas\n[Timer]\nOnBootSec=3min\nOnUnitActiveSec=5min\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/aura-facturas-actualizar.timer
printf '[Unit]\nDescription=Respaldo de Aura Facturas\n[Service]\nType=oneshot\nUser=aura-facturas\nNice=15\nExecStart=/usr/local/bin/aura-facturas-respaldo\n' > /etc/systemd/system/aura-facturas-respaldo.service
printf '[Unit]\nDescription=Respaldo diario de Aura Facturas\n[Timer]\nOnCalendar=*-*-* 04:50\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/aura-facturas-respaldo.timer
systemctl daemon-reload
systemctl enable -q --now aura-facturas aura-facturas-actualizar.timer aura-facturas-respaldo.timer
sleep 3
curl -fsS http://127.0.0.1:$PORT/api/salud >/dev/null

# 5) Sitio nuevo en Caddy (no cambia los que ya existen)
IP=$(curl -fsS4 https://ifconfig.me || curl -fsS4 https://api.ipify.org)
DOM="facturas.$(echo "$IP" | tr . -).sslip.io"
CF=/etc/caddy/Caddyfile
if ! grep -q "^$DOM" $CF; then
  cp -p $CF $CF.antes-aura-facturas
  printf '\n%s {\n\tencode gzip\n\treverse_proxy 127.0.0.1:%s\n}\n' "$DOM" "$PORT" >> $CF
  if caddy validate --config $CF --adapter caddyfile >/dev/null 2>&1; then caddy reload --config $CF --adapter caddyfile 2>/dev/null || systemctl reload caddy
  else echo "Caddy no acepto el cambio; se deja como estaba"; cp -p $CF.antes-aura-facturas $CF; exit 1; fi
fi
echo "AURA-FACTURAS-OK https://$DOM"
