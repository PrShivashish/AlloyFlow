#!/bin/bash
set -eu
export PORT="${PORT:-10000}"
[[ "$PORT" =~ ^[0-9]{4,5}$ && "$PORT" -ge 1024 && "$PORT" -le 65535 && "$PORT" -ne 8000 ]]
export SITE_HOST="${RENDER_EXTERNAL_HOSTNAME:?missing hostname}"
[[ "$SITE_HOST" =~ ^[a-z0-9-]+\.onrender\.com$ ]]
export DJANGO_SETTINGS_MODULE=config.settings.public_demo
envsubst '$PORT $SITE_HOST' < /app/nginx.render.conf > /tmp/nginx.conf
nginx -t -c /tmp/nginx.conf
gunicorn config.wsgi:application --preload --bind 127.0.0.1:8000 --workers 1 --threads 2 --timeout 60 --graceful-timeout 25 &
api=$!
nginx -c /tmp/nginx.conf -g 'daemon off;' &
web=$!
trap 'kill -TERM "$web" "$api" 2>/dev/null || true; wait || true' EXIT
wait -n || exit 1
exit 1
