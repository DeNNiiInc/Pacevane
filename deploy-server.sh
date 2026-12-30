#!/bin/bash

# ============================================================================
# Initial Server Deployment Script
# ============================================================================
# This script will be run ONCE on the server to:
# 1. Clone the repository
# 2. Install dependencies
# 3. Set up systemd service
# 4. Configure Nginx
# 5. Optionally set up auto-sync
# ============================================================================

set -e
if [ ! -r /etc/pacevane.env ] || ! grep -q '^PACEVANE_ORIGIN=https://' /etc/pacevane.env ||
   ! grep -q '^PACEVANE_USERS=/' /etc/pacevane.env; then
    echo "Configure PACEVANE_ORIGIN and PACEVANE_USERS in /etc/pacevane.env first. See DEPLOYMENT.md." >&2
    exit 1
fi

# This is a public repository. No GitHub credential is required.
if ! command -v jq >/dev/null; then
    apt-get update && apt-get install -y jq
fi
APP_NAME=$(jq -er '.appName' deploy-config.json)
REMOTE_PATH=$(jq -er '.remotePath' deploy-config.json)
GITHUB_REPO=$(jq -er '.github.repo' deploy-config.json)
[[ "$APP_NAME" =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]] || exit 1
[[ "$GITHUB_REPO" =~ ^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+$ ]] || exit 1
[[ "$REMOTE_PATH" =~ ^/[A-Za-z0-9/_-]+$ ]] || exit 1
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if(major<22 || (major===22 && minor<19)) process.exit(1)'
# Install git if not present
if ! command -v git &> /dev/null; then
    echo "📦 Installing git..."
    apt-get update && apt-get install -y git
fi

# Install ffmpeg if not present
if ! command -v ffmpeg &> /dev/null; then
    echo "📦 Installing ffmpeg..."
    apt-get update && apt-get install -y ffmpeg
fi

# Install traceroute if not present
if ! command -v traceroute &> /dev/null; then
    echo "📦 Installing traceroute..."
    apt-get update && apt-get install -y traceroute
fi

# Create app directory
echo "📁 Creating application directory: $REMOTE_PATH"
mkdir -p "$REMOTE_PATH"
cd "$REMOTE_PATH"

if [ -d .git ]; then
    git pull --ff-only origin main
else
    git clone --branch main "https://github.com/${GITHUB_REPO}.git" .
fi

# Install Node.js dependencies
echo "📦 Installing dependencies..."
npm ci --omit=dev
if ! id -u pacevane >/dev/null 2>&1; then
    useradd --system --home-dir /var/lib/pacevane --shell /usr/sbin/nologin pacevane
fi
install -d -o pacevane -g pacevane -m 0750 "${REMOTE_PATH}/reports" "${REMOTE_PATH}/reports/.history"

# Create systemd service
echo "⚙️ Creating systemd service..."
cat > "/etc/systemd/system/${APP_NAME}.service" << EOF
[Unit]
Description=${APP_NAME} Service
After=network.target

[Service]
Type=simple
User=pacevane
Environment=HOME=/var/lib/pacevane
StateDirectory=pacevane
WorkingDirectory=${REMOTE_PATH}
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production
EnvironmentFile=/etc/pacevane.env
Environment=PORT=3000

# Logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${APP_NAME}

[Install]
WantedBy=multi-user.target
EOF

# Reload systemd and start service
echo "🔄 Starting service..."
systemctl daemon-reload
systemctl enable "$APP_NAME"
systemctl start "$APP_NAME"

# Wait and check status
sleep 2
systemctl status "$APP_NAME" --no-pager

# Configure Nginx
echo "🌐 Configuring Nginx..."
cat > "/etc/nginx/sites-available/${APP_NAME}" << EOF
server {
    listen 127.0.0.1:8080;
    server_name _;

    # Express serves the application, reports and local Leaflet assets.
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_read_timeout 600s;
        proxy_set_header Host \$host;
        # The outer TLS proxy must overwrite this header. Missing values redirect.
        proxy_set_header X-Forwarded-Proto \$http_x_forwarded_proto;
    }
}
EOF

# Preserve unrelated sites. If there is a conflict, resolve it before enabling this site.
ln -sfn "/etc/nginx/sites-available/${APP_NAME}" "/etc/nginx/sites-enabled/${APP_NAME}"
nginx -t
systemctl reload nginx

if [ "${ENABLE_AUTO_SYNC:-0}" = 1 ]; then
    JOB="*/5 * * * * cd ${REMOTE_PATH} && /bin/bash auto-sync.sh ${APP_NAME}"
    existing=$(crontab -l 2>/dev/null || true)
    if ! grep -Fqx "$JOB" <<<"$existing"; then
        printf '%s\n%s\n' "$existing" "$JOB" | crontab -
    fi
fi
echo "Check the service with systemctl status ${APP_NAME}"
