#!/bin/sh
set -eu

# Provision dedicated non-superuser roles:
#   af_migrator: owns schema public & migrated tables; runs migrations and optional seed
#   af_runtime : restricted non-owner application identity (zero DDL, zero admin)
# Uses psql \getenv so passwords are never placed on the psql command line (argv).

: "${POSTGRES_HOST:?POSTGRES_HOST is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_ADMIN_USER:?POSTGRES_ADMIN_USER is required}"
: "${POSTGRES_ADMIN_PASSWORD:?POSTGRES_ADMIN_PASSWORD is required}"
: "${AF_MIGRATOR_USER:?AF_MIGRATOR_USER is required}"
: "${AF_MIGRATOR_PASSWORD:?AF_MIGRATOR_PASSWORD is required}"
: "${AF_RUNTIME_USER:?AF_RUNTIME_USER is required}"
: "${AF_RUNTIME_PASSWORD:?AF_RUNTIME_PASSWORD is required}"

export PGPASSWORD="${POSTGRES_ADMIN_PASSWORD}"

psql -v ON_ERROR_STOP=1 \
  -h "${POSTGRES_HOST}" \
  -p "${POSTGRES_PORT:-5432}" \
  -U "${POSTGRES_ADMIN_USER}" \
  -d "${POSTGRES_DB}" <<'EOSQL'
\getenv db_name POSTGRES_DB
\getenv migrator_user AF_MIGRATOR_USER
\getenv migrator_pw AF_MIGRATOR_PASSWORD
\getenv runtime_user AF_RUNTIME_USER
\getenv runtime_pw AF_RUNTIME_PASSWORD

SELECT format(
  'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD %L',
  :'migrator_user', :'migrator_pw'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'migrator_user')
\gexec

SELECT format(
  'ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD %L',
  :'migrator_user', :'migrator_pw'
)
\gexec

SELECT format(
  'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD %L',
  :'runtime_user', :'runtime_pw'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'runtime_user')
\gexec

SELECT format(
  'ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD %L',
  :'runtime_user', :'runtime_pw'
)
\gexec

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I, %I', :'db_name', :'migrator_user', :'runtime_user') \gexec

REVOKE ALL ON SCHEMA public FROM PUBLIC;
SELECT format('ALTER SCHEMA public OWNER TO %I', :'migrator_user') \gexec
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'migrator_user') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'runtime_user') \gexec

SELECT format('ALTER ROLE %I SET search_path = public', :'migrator_user') \gexec
SELECT format('ALTER ROLE %I SET search_path = pg_catalog, public', :'runtime_user') \gexec

SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC',
  :'migrator_user'
) \gexec
SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC',
  :'migrator_user'
) \gexec
SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC',
  :'migrator_user'
) \gexec
EOSQL

echo "Provisioned least-privilege roles (${AF_MIGRATOR_USER}, ${AF_RUNTIME_USER})."
