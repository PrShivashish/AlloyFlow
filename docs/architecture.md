# Architecture overview

AlloyFlow is a modular monolith designed around strong transactional consistency for manufacturing procurement reconciliation.

## Service boundaries

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Web gateway | `nginxinc/nginx-unprivileged:1.27-alpine` | Serves the built React SPA and reverse-proxies `/api/v1/*` on the same origin with CSP, `X-Frame-Options: DENY`, `nosniff`, and `no-store` API headers. |
| Frontend client | React 18, TypeScript, Vite 6, Tailwind 3.4, TanStack Query | Renders the public entry, auth flows, work queue, order ledger, and task dialogs using exact `BigInt` decimal formatting. |
| Application API | Django 5 + Django REST Framework | Enforces authentication, CSRF, role & plant authorization, idempotency keys, optimistic concurrency (`If-Match`), and domain invariants. |
| Database | PostgreSQL 17 | Stores commercial terms, receipts, inspections, discrepancy cases, and append-only audit events using `Decimal(12,3)` quantities. |

## Backend domain modules

- `apps/identity`: organizations, plants, memberships, roles (`BUYER`, `STORES`, `QA`), session authentication, CSRF metadata attachment, password reset/invites, and rate limiting.
- `apps/demo`: isolated per-visitor synthetic workspaces, atomic reset, persona switching scoped to `select_for_update(of=("self",))`, idle/absolute expiry, and cleanup command.
- `apps/catalog`: plant-scoped suppliers and material specifications.
- `apps/purchasing`: purchase order issuance with frozen commercial terms and initial audit event.
- `apps/receiving`: weighbridge receipt recording (gross, tare, net, declared variance, tolerance evaluation, capacity enforcement).
- `apps/quality`: QA inspection decisions (accepted, rejected, mixed), mandatory rejection code/evidence/note, automatic quality case creation.
- `apps/reconciliation`: discrepancy case resolution, closure precondition checks, and exact balance ledger selectors.
- `apps/history`: append-only audit events recording actor, role, request ID, version, and before/after quantity snapshots.
- `apps/core`: decimal parsing/formatting, error envelope, request-ID middleware, pagination, and capability-aware health readiness.

## Database role separation (`docker-compose.hardened.yml`)

| Role | Scope |
| --- | --- |
| `af_admin` | Initial provisioning and grant application only (never passed to `api` or `web`). |
| `af_migrator` | Schema migrations and optional seed job only (never passed to `api` or `web`). |
| `af_runtime` | Non-owner runtime role used by `api`. Zero DDL; `SELECT, INSERT` only on append-only receipt, inspection, and audit tables. |

Profile-aware grants are controlled via `ALLOYFLOW_DB_PROFILE=base|onboarding|demo` in `infra/db/02-apply-grants.sh`.

## CSRF & session transitions

1. `GET /api/v1/session/` sets the deployment-configured CSRF cookie and returns the Django-issued masked `csrf_token` alongside `csrf_cookie_name`.
2. Unsafe frontend requests send that exact token in `X-CSRFToken`. The client never guesses competing cookies or suffix-matches across deployments sharing a host.
3. Login, password change, persona switching, and demo reset rotate tokens and return fresh CSRF metadata.
4. During persona switches or resets, the frontend cancels in-flight queries and suppresses transient outgoing `401` redirects before mounting the next persona context keyed by `(user.id, demoEpoch)`.
