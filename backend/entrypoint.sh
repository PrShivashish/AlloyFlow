#!/bin/sh
set -eu

# API container MUST NOT run database migrations on startup.
# Migrations execute in the separate one-shot `migrate` job as `af_migrator`.
exec "$@"
