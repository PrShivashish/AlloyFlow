# AlloyFlow

**[Open the live demo ↗](https://alloyflow-demo.onrender.com/)** · No sign-up required · Isolated sample data

Choose **Explore live demo** and open **AF-1056**. Switch between Stores, QA and Buyer to follow a delivery through inspection and closure. The first visit after inactivity can take about a minute.

Two trucks deliver 4,600 kg against a 4,500 kg order. Quality assurance rejects 100 kg from the first load and accepts the replacement. The balance is zero. Why is the order still open?

AlloyFlow tracks each weighbridge ticket, the inspection result and the buyer’s decision on any discrepancy. The ledger below shows the moment before the buyer resolves the case.

[![AlloyFlow CI](https://github.com/PrShivashish/AlloyFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/PrShivashish/AlloyFlow/actions/workflows/ci.yml)

**Product case study** · [Jira decisions and acceptance checks](docs/Delivery.md) · [Figma buyer view](https://www.figma.com/design/mJCprgULzva8fX0Qs8BGEf/AlloyFlow-%C2%B7-Who-can-close-AF-1056-?node-id=3-79) · [Notion brief](https://app.notion.com/p/AlloyFlow-Why-100-accepted-can-still-mean-open-43f9803cfc86802faedbd638c0c26c4e)

**Engineering** · [Walkthrough](#walkthrough) · [Architecture](#architecture) · [Ledger rules](#what-keeps-the-ledger-correct) · [Run locally](#run-locally) · [Tests](#verification)

<a href="docs/media/replacement-blocked.png">
  <img src="docs/media/replacement-blocked.png" alt="AlloyFlow reconciliation ledger for purchase order AF-1056 at version 5 showing 4,500.000 kg ordered, 4,600.000 kg received, 4,500.000 kg accepted, 100.000 kg rejected, 0.000 kg outstanding, and 1 open discrepancy case blocking closure." width="100%" />
</a>

*Purchase order `AF-1056` at `v5`: the replacement load brought accepted weight to **4,500.000 / 4,500.000 kg (100.0%)**, yet closure stays blocked until the buyer resolves the open quality rejection case.*

---

## Why a fully accepted order can stay open

In bulk manufacturing procurement, physical receipt, quality acceptance, and commercial closure happen on different teams and different timelines:

1. **Stores** weighs a truck and records **4,500.000 kg** net for PO `AF-1056`.
2. **QA** inspects the load, accepts **4,400.000 kg**, and rejects **100.000 kg** as off-grade. That opens a quality discrepancy case and leaves **100.000 kg** outstanding.
3. **Stores** receives a **100.000 kg** replacement delivery (**4,600.000 kg** total received across two tickets).
4. **QA** accepts the replacement. Accepted weight now equals ordered weight (**4,500.000 kg**), and outstanding drops to **0.000 kg** — **but closure is still blocked** because the original discrepancy case remains open.
5. **Buyer** resolves the case with ticket `TEST-W-02` as evidence (quantities stay unchanged at `v6`), then permanently closes the order as read-only at `v7`.

A rounded fulfillment percentage never grants permission to close an order.

---

## Walkthrough

Expand any checkpoint below to follow the real application from public entry to final read-only close. All screenshots come from a fresh isolated synthetic workspace.

<details open>
<summary><strong>1. Work queue (Buyer view)</strong> — prioritize orders, open cases, and waiting teams</summary>

<br />

<a href="docs/media/work-queue.png">
  <img src="docs/media/work-queue.png" alt="AlloyFlow work queue showing nine open purchase orders with supplier, material, ordered weight, outstanding weight, awaiting QA weight, open cases, due date, and role-appropriate next steps." width="100%" />
</a>

Each row separates actionable steps (`Close order`, `Resolve cases`) from passive waiting states (`Waiting for Stores`, `Waiting for QA`) using structured server quantities and state codes rather than guessing from display text.

</details>

<details>
<summary><strong>2. Public entry &amp; interactive replay</strong> — weighbridge drawing and sample narrative</summary>

<br />

<a href="docs/media/landing.png">
  <img src="docs/media/landing.png" alt="AlloyFlow public landing page with a technical weighbridge truck drawing, Explore live demo action, and a four-checkpoint illustrative replay of AF-1056." width="100%" />
</a>

The public entry explains the core failure mode above the fold and offers a keyboard-accessible four-checkpoint replay separate from live demo data.

</details>

<details>
<summary><strong>3. QA rejects 100 kg (AF-1056 · v3)</strong> — two blockers open simultaneously</summary>

<br />

<a href="docs/media/qa-decision.png">
  <img src="docs/media/qa-decision.png" alt="AF-1056 at v3 after QA accepted 4,400.000 kg and rejected 100.000 kg, leaving 100.000 kg outstanding and 1 open quality discrepancy case." width="100%" />
</a>

Rejected weight stays visible in received history (`4,500.000 kg`) without counting toward fulfillment (`4,400.000 kg` accepted). Both `100.000 kg` remaining and `1 open case` block closure.

</details>

<details>
<summary><strong>4. Order closed &amp; read-only (AF-1056 · v7)</strong> — permanent ledger and audit history</summary>

<br />

<a href="docs/media/closed-ledger.png">
  <img src="docs/media/closed-ledger.png" alt="AF-1056 at v7 permanently closed and read-only, showing 4,600.000 kg received, 4,500.000 kg accepted, 100.000 kg rejected, zero open cases, and the resolved case with replacement evidence." width="100%" />
</a>

Closing requires zero outstanding weight, zero awaiting QA, zero open cases, the issuing buyer role, and an explicit confirmation. Reloading preserves `v7`, both weighbridge tickets, the resolved case, and seven append-only audit events.

</details>

<details>
<summary><strong>5. Mobile work queue (390 × 844)</strong> — compact phone triage</summary>

<br />

<a href="docs/media/mobile-queue.png">
  <img src="docs/media/mobile-queue.png" alt="AlloyFlow work queue on a 390 by 844 mobile viewport displaying the demo role switcher, compact search and filter toggle, and the first open purchase orders above the fold." width="360" />
</a>

Secondary filters and material specifications collapse cleanly on narrow screens so the first purchase orders appear in the upper half of the viewport.

</details>

---

## Architecture

AlloyFlow is a **modular monolith** served behind a single same-origin Nginx gateway. There are no microservices or external message brokers — every workflow invariant executes inside PostgreSQL transactions.

```mermaid
flowchart LR
  UI["React 18 + TypeScript\nVite / Tailwind / TanStack Query"]
  GW["Nginx Gateway\nStatic SPA + /api reverse proxy\nCSP & security headers"]
  API["Django REST Framework\nCSRF + Session auth\nIdempotency & If-Match"]

  subgraph Domains["Backend Domain Modules"]
    ID["identity\nOrgs, plants, roles, auth"]
    DM["demo\nIsolated per-visitor workspaces"]
    PU["purchasing & catalog\nPO terms, suppliers, specs"]
    RC["receiving & quality\nWeighbridge tickets & QA"]
    RE["reconciliation & history\nCases, closure & audit trail"]
  end

  DB[("PostgreSQL 17\nDecimal(12,3) & row locks\nRestricted af_runtime role")]

  UI -->|"Same-origin HTTPS/HTTP"| GW
  GW -->|"/api/v1/*"| API
  API --> Domains
  Domains -->|"Least-privilege SQL"| DB
```

*Text alternative: The React/TypeScript SPA communicates over same-origin HTTP with an unprivileged Nginx gateway, which serves static assets and proxies `/api/v1/*` requests to a Django REST API organized into domain modules (`identity`, `demo`, `catalog`, `purchasing`, `receiving`, `quality`, `reconciliation`, `history`) backed by PostgreSQL 17 running under the restricted `af_runtime` database role.*

See [docs/architecture.md](docs/architecture.md) for module boundaries, database role separation, and CSRF handling.

---

## What keeps the ledger correct

Every quantity rule is enforced on the server inside PostgreSQL transactions and mirrored in the client using exact `BigInt` decimal arithmetic ([decimal.ts](frontend/src/lib/decimal.ts)):

| Equation | Meaning |
| --- | --- |
| `R = A + H + J` | **Mass conservation:** received net weight equals accepted + awaiting QA + rejected. |
| `Q − A = Outstanding` | Rejected weight never reduces the contracted quantity `Q` still owed to the plant. |
| `Q − A − H = Available to receive` | Receiving capacity accounts for loads still waiting in QA to prevent accidental over-booking. |

Key engineering safeguards:

- **Exact decimal quantities** — all weights use `Decimal(12,3)` (`kg`) on the server and scaled `BigInt` millikilograms on the client; binary floating-point is never used for balances, tolerances, or closure.
- **Exact tolerance checks** — weight variance opens a `WEIGHT` discrepancy case iff `|V| × 100 > D × p` (equality is strictly in tolerance).
- **Optimistic concurrency & row locking** — mutations require `If-Match: "<version>"` and lock the target row in PostgreSQL (`select_for_update`), preventing double-inspection, race-to-close, or stale writes. Demo persona switching explicitly scopes locks to `select_for_update(of=("self",))` so the restricted `af_runtime` role never requests locks on joined org/plant tables.
- **Idempotent uncertain retries** — unsafe mutations require an `Idempotency-Key`. When a network timeout or `503` makes save status ambiguous, the UI preserves the exact payload and key for safe retry ([OrderDetailPage.test.tsx](frontend/src/test/OrderDetailPage.test.tsx)).
- **Append-only audit & restricted runtime** — the hardened Compose stack separates `af_admin`, `af_migrator`, and `af_runtime`. The API connects as `af_runtime` with zero DDL and `SELECT, INSERT` only on audit, receipt, and inspection tables ([02-apply-grants.sh](infra/db/02-apply-grants.sh)).
- **Explicit CSRF metadata** — session and auth responses return Django's masked `csrf_token` and exact `csrf_cookie_name` ([auth.py](backend/apps/identity/auth.py)), eliminating cookie-name guessing when multiple local apps share a host.

### Engineering tradeoffs

- **Modular monolith over microservices:** keeping PO issue, receipt posting, QA inspection, case resolution, and audit logging in one database transaction makes mass-conservation invariants atomic without distributed sagas.
- **Same-origin cookie sessions + CSRF over JWT in `localStorage`:** keeps credentials out of JavaScript storage and allows instant server-side session revocation on logout, password reset, and demo expiry.
- **Demo-first isolated workspaces:** each demo visitor receives an isolated synthetic organization/plant with persona switching (`Buyer`, `Stores`, `QA`), reset, and automatic expiry cleanup — no shared mutable public sandbox.

---

## Run locally

> Requires Docker Desktop (or Docker Engine with Compose v2). No pre-existing `.env` file or hosted credentials are required for the local demo.

### Quick start (Windows PowerShell)

```powershell
# Generate disposable local-only secrets in your current shell session
function New-LocalSecret([int]$Len = 32) {
  $bytes = New-Object byte[] $Len
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return ([Convert]::ToBase64String($bytes) -replace '[+/=]','a')
}

$env:POSTGRES_DB = "alloyflow_hardened"
$env:POSTGRES_ADMIN_USER = "af_admin"
$env:POSTGRES_ADMIN_PASSWORD = New-LocalSecret
$env:AF_MIGRATOR_USER = "af_migrator"
$env:AF_MIGRATOR_PASSWORD = New-LocalSecret
$env:AF_RUNTIME_USER = "af_runtime"
$env:AF_RUNTIME_PASSWORD = New-LocalSecret
$env:DJANGO_SECRET_KEY = New-LocalSecret 48
$env:ALLOYFLOW_PORT = "8095"
$env:ALLOYFLOW_DB_PROFILE = "demo"
$env:ALLOYFLOW_ALLOW_DEMO_GRANTS = "true"
$env:ALLOYFLOW_DEMO_ENABLED = "true"
$env:ALLOYFLOW_REGISTRATION_ENABLED = "false"

docker compose -p alloyflow-hardened -f docker-compose.hardened.yml up -d --build db api web
```

### Quick start (macOS / Linux / Bash)

```bash
export POSTGRES_DB=alloyflow_hardened
export POSTGRES_ADMIN_USER=af_admin
export POSTGRES_ADMIN_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
export AF_MIGRATOR_USER=af_migrator
export AF_MIGRATOR_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
export AF_RUNTIME_USER=af_runtime
export AF_RUNTIME_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
export DJANGO_SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
export ALLOYFLOW_PORT=8095
export ALLOYFLOW_DB_PROFILE=demo
export ALLOYFLOW_ALLOW_DEMO_GRANTS=true
export ALLOYFLOW_DEMO_ENABLED=true
export ALLOYFLOW_REGISTRATION_ENABLED=false

docker compose -p alloyflow-hardened -f docker-compose.hardened.yml up -d --build db api web
```

Once healthy, open **`http://127.0.0.1:8095/`** (local startup required — this repository does not host a live public URL) and click **Explore live demo**. Switch between **Buyer**, **Stores**, and **QA** in the top demo bar to walk through `AF-1056` from `v1` to `v7`.

To stop safely **without deleting data**:

```bash
docker compose -p alloyflow-hardened -f docker-compose.hardened.yml stop
```

Full walkthrough steps and the `AF-1042` closed fixture notes are in [docs/local-demo.md](docs/local-demo.md).

---

## Verification

| Layer | Command | Latest verified scope |
| --- | --- | --- |
| Backend tests | `pytest` (PostgreSQL 17) | `41/41` passing (domain, auth isolation, concurrency, demo, CSRF metadata, `AF-1056`) |
| Backend static checks | `ruff check .` · `bandit -r apps config -q` | Clean across `apps` and `config` |
| Frontend tests | `npm test` (Vitest + RTL) | `31/31` passing across 6 test files |
| Frontend lint / types / build | `npm run lint` · `npm run typecheck` · `npm run build` | Clean (`tsconfig.app.json` + `tsconfig.node.json`) |
| Live browser E2E | Chrome against `http://127.0.0.1:8095/` (`af_runtime`) | Competing-cookie CSRF `201`, `AF-1056` `v1 → v7` persisted reload, `AF-1042` `v8`, `360px` & `1440px` layouts, `Reset` & `Exit` |

---

## Current limitations

- **Public demo:** Render serves the application over HTTPS with PostgreSQL on Neon. Only use sample data. Private sign-in, registration and password recovery are disabled on the public site.
- **Testing scope:** browser E2E checks ran on Chromium desktop and mobile viewports; Safari/Firefox, physical touch devices, and full screen-reader audits remain untested.
- **Email delivery:** the default local demo uses Django's console email backend. Self-service registration and password recovery emails are not delivered to external inboxes in local demo mode.
- **Tenant isolation:** enforced in the Django service/queryset layer with plant-scoped unique constraints (PostgreSQL RLS is not enabled).

---

<!-- project-guide -->
## Source map

[**Open live project**](https://alloyflow-demo.onrender.com/) · [Browse source](https://github.com/PrShivashish/AlloyFlow/tree/main) · [Commit history](https://github.com/PrShivashish/AlloyFlow/commits/main/)

Open the demo order AF-1056. Compare accepted quantity with the remaining closure conditions, then follow the decision into the ledger rules.

<details>
<summary><strong>Follow the implementation</strong></summary>

[DESIGN.md](./DESIGN.md) → [backend](./backend) → [frontend](./frontend)

</details>

<!-- /project-guide -->
