#!/bin/sh
set -eu

# Idempotently revoke all excess privileges and apply exact minimum table/column
# grants to `af_runtime` after migrations have created tables.

: "${POSTGRES_HOST:?POSTGRES_HOST is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_ADMIN_USER:?POSTGRES_ADMIN_USER is required}"
: "${POSTGRES_ADMIN_PASSWORD:?POSTGRES_ADMIN_PASSWORD is required}"
: "${AF_MIGRATOR_USER:?AF_MIGRATOR_USER is required}"
: "${AF_RUNTIME_USER:?AF_RUNTIME_USER is required}"

export PGPASSWORD="${POSTGRES_ADMIN_PASSWORD}"

psql -v ON_ERROR_STOP=1 \
  -h "${POSTGRES_HOST}" \
  -p "${POSTGRES_PORT:-5432}" \
  -U "${POSTGRES_ADMIN_USER}" \
  -d "${POSTGRES_DB}" \
  -v migrator_user="${AF_MIGRATOR_USER}" \
  -v runtime_user="${AF_RUNTIME_USER}" <<'EOSQL'
-- Wipe any prior grants on public schema objects before applying exact allowlist
SELECT format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, %I', :'runtime_user') \gexec
SELECT format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, %I', :'runtime_user') \gexec
SELECT format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, %I', :'runtime_user') \gexec
SELECT format('REVOKE ALL ON SCHEMA public FROM PUBLIC, %I', :'runtime_user') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'runtime_user') \gexec

-- Read-only reference tables (ZERO UPDATE/INSERT/DELETE in base profile)
SELECT format(
  'GRANT SELECT ON identity_organization, identity_plant, identity_useraccount, identity_demoworkspace, catalog_supplier, catalog_material TO %I',
  :'runtime_user'
) \gexec

-- identity_membership: SELECT + UPDATE(created_at) ONLY so PostgreSQL allows FOR SHARE row locking.
-- display_name, role, plant_id, is_active, user_id remain strictly non-writable (42501) in base profile.
SELECT format('GRANT SELECT ON identity_membership TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (created_at) ON identity_membership TO %I', :'runtime_user') \gexec

-- auth_user: SELECT + UPDATE(last_login) for Django update_last_login signal only
SELECT format('GRANT SELECT ON auth_user TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (last_login) ON auth_user TO %I', :'runtime_user') \gexec

-- Session & DB-backed login rate-limit tables
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON django_session TO %I', :'runtime_user') \gexec
SELECT format(
  'GRANT SELECT, INSERT, DELETE ON identity_loginattempt TO %I',
  :'runtime_user'
) \gexec
SELECT format(
  'GRANT UPDATE (window_start, attempts) ON identity_loginattempt TO %I',
  :'runtime_user'
) \gexec

-- Append-only ledger & audit tables (NO UPDATE, NO DELETE, NO TRUNCATE in ALL profiles)
SELECT format(
  'GRANT SELECT, INSERT ON history_auditevent, receiving_receipt, quality_inspection TO %I',
  :'runtime_user'
) \gexec

-- Business state tables with exact column-scoped UPDATE allowlists
SELECT format('GRANT SELECT, INSERT ON purchasing_purchaseorder TO %I', :'runtime_user') \gexec
SELECT format(
  'GRANT UPDATE (status, closed_at) ON purchasing_purchaseorder TO %I',
  :'runtime_user'
) \gexec

SELECT format('GRANT SELECT, INSERT ON purchasing_purchaseorderline TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (version) ON purchasing_purchaseorderline TO %I', :'runtime_user') \gexec

SELECT format('GRANT SELECT, INSERT ON reconciliation_discrepancycase TO %I', :'runtime_user') \gexec
SELECT format(
  'GRANT UPDATE (status, outcome, resolution_evidence_ref, resolution_note, resolver_id, resolved_at) ON reconciliation_discrepancycase TO %I',
  :'runtime_user'
) \gexec

SELECT format('GRANT SELECT, INSERT ON core_actionkey TO %I', :'runtime_user') \gexec
SELECT format(
  'GRANT UPDATE (outcome_id, order_id, committed_version, response_payload) ON core_actionkey TO %I',
  :'runtime_user'
) \gexec
EOSQL

DB_PROFILE="${ALLOYFLOW_DB_PROFILE:-base}"
ALLOW_DEMO="${ALLOYFLOW_ALLOW_DEMO_GRANTS:-false}"

case "${DB_PROFILE}" in
  base)
    echo "Applied exact least-privilege BASE grants to ${AF_RUNTIME_USER}."
    ;;
  onboarding|demo)
    psql -v ON_ERROR_STOP=1 \
      -h "${POSTGRES_HOST}" \
      -p "${POSTGRES_PORT:-5432}" \
      -U "${POSTGRES_ADMIN_USER}" \
      -d "${POSTGRES_DB}" <<'EOSQL'
\getenv runtime_user AF_RUNTIME_USER
-- Identity, onboarding, password recovery, invitations & plant-scoped catalog provisioning
SELECT format('GRANT INSERT ON identity_organization, identity_plant, identity_membership, identity_useraccount, identity_actiontoken, catalog_supplier, catalog_material, auth_user TO %I', :'runtime_user') \gexec
SELECT format('GRANT USAGE, SELECT ON SEQUENCE auth_user_id_seq TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (email_verified, is_org_admin, session_version) ON identity_useraccount TO %I', :'runtime_user') \gexec
SELECT format('GRANT SELECT ON identity_actiontoken TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (used_at, revoked_at) ON identity_actiontoken TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (is_active) ON catalog_supplier, catalog_material TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (password) ON auth_user TO %I', :'runtime_user') \gexec
EOSQL
    if [ "${DB_PROFILE}" = "demo" ]; then
      if [ "${ALLOW_DEMO}" != "true" ]; then
        echo "Refusing ALLOYFLOW_DB_PROFILE=demo without ALLOYFLOW_ALLOW_DEMO_GRANTS=true" >&2
        exit 1
      fi
      psql -v ON_ERROR_STOP=1 \
        -h "${POSTGRES_HOST}" \
        -p "${POSTGRES_PORT:-5432}" \
        -U "${POSTGRES_ADMIN_USER}" \
        -d "${POSTGRES_DB}" <<'EOSQL'
\getenv runtime_user AF_RUNTIME_USER
-- Demo-only isolated workspace lifecycle grants (append-only audit/receipt/inspection preserved)
SELECT format('GRANT INSERT ON identity_demoworkspace TO %I', :'runtime_user') \gexec
SELECT format('GRANT SELECT, UPDATE (is_active, last_active_at, idle_expires_at, reset_count) ON identity_demoworkspace TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (is_active) ON identity_membership TO %I', :'runtime_user') \gexec
SELECT format('GRANT UPDATE (is_active) ON auth_user TO %I', :'runtime_user') \gexec
EOSQL
      echo "Applied exact least-privilege DEMO profile grants to ${AF_RUNTIME_USER} (append-only audit/receipt/inspection preserved)."
    else
      echo "Applied exact least-privilege ONBOARDING profile grants to ${AF_RUNTIME_USER} (demo provisioning excluded)."
    fi
    ;;
  *)
    echo "Invalid ALLOYFLOW_DB_PROFILE: ${DB_PROFILE} (expected base, onboarding, or demo)" >&2
    exit 1
    ;;
esac
