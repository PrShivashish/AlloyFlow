#!/bin/sh
set -eu

# OPTIONAL demo-only privilege overlay for isolated interactive demonstration deployments.
# NEVER run this script against a production database!
# Allows `af_runtime` to provision isolated `is_demo=True` workspaces on demand
# while keeping `history_auditevent`, `receiving_receipt`, and `quality_inspection`
# strictly append-only (zero UPDATE/DELETE/TRUNCATE).

: "${POSTGRES_HOST:?POSTGRES_HOST is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_ADMIN_USER:?POSTGRES_ADMIN_USER is required}"
: "${POSTGRES_ADMIN_PASSWORD:?POSTGRES_ADMIN_PASSWORD is required}"
: "${AF_RUNTIME_USER:?AF_RUNTIME_USER is required}"
: "${ALLOYFLOW_ALLOW_DEMO_GRANTS:?Set ALLOYFLOW_ALLOW_DEMO_GRANTS=true explicitly for demo deployments}"

if [ "${ALLOYFLOW_ALLOW_DEMO_GRANTS}" != "true" ]; then
  echo "Refusing to apply demo grants without ALLOYFLOW_ALLOW_DEMO_GRANTS=true" >&2
  exit 1
fi

export PGPASSWORD="${POSTGRES_ADMIN_PASSWORD}"

psql -v ON_ERROR_STOP=1 \
  -h "${POSTGRES_HOST}" \
  -p "${POSTGRES_PORT:-5432}" \
  -U "${POSTGRES_ADMIN_USER}" \
  -d "${POSTGRES_DB}" <<'EOSQL'
\getenv runtime_user AF_RUNTIME_USER

-- Provisioning isolated demo organizations, plants, users, memberships & catalog rows
SELECT format('GRANT INSERT ON identity_organization, identity_plant, identity_membership, identity_useraccount, identity_demoworkspace, identity_actiontoken, catalog_supplier, catalog_material, auth_user TO %I', :'runtime_user') \gexec

-- auth_user uses an integer PK sequence (all AlloyFlow domain models use UUID PKs)
SELECT format('GRANT USAGE, SELECT ON SEQUENCE auth_user_id_seq TO %I', :'runtime_user') \gexec

-- Scoped column updates for lifecycle expiration, password recovery, email verify & invite consumption
SELECT format('GRANT SELECT, UPDATE (is_active, last_active_at, idle_expires_at, reset_count) ON identity_demoworkspace TO %I', :'runtime_user') \gexec
SELECT format('GRANT SELECT ON identity_useraccount TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (email_verified, is_org_admin, session_version) ON identity_useraccount TO %I', :'runtime_user') \gexec
SELECT format('GRANT SELECT ON identity_actiontoken TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (used_at, revoked_at) ON identity_actiontoken TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (is_active) ON identity_membership TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (is_active, password) ON auth_user TO %I', :'runtime_user') \gexec
EOSQL

echo "Applied demo-only provisioning grants to ${AF_RUNTIME_USER} (append-only audit/receipt/inspection preserved)."
