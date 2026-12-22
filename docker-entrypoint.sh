#!/bin/sh
# Starts as root only to take ownership of the data volume (volumes created by
# older images belong to root), then runs the app as the unprivileged user.
set -e

if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data
  chown -R node:node /app/data
  exec su-exec node "$@"
fi

exec "$@"
