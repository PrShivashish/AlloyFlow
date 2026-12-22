# Local demo guide

This guide walks through starting an isolated local AlloyFlow demo and reproducing the core `AF-1056` and `AF-1042` scenarios.

## Prerequisites

- Docker Desktop (Windows/macOS) or Docker Engine with Compose v2 (Linux).
- Free loopback port `8095` (override via `ALLOYFLOW_PORT` if needed).

## 1. Start the hardened local stack

Use the PowerShell or Bash commands in the [README](../README.md#run-locally). They generate disposable random passwords in your current shell session and start:

- `db` (`postgres:17-alpine`)
- `db-roles` → `migrate` → `db-grants` (one-shot init containers using least-privilege separation)
- `api` (Django REST Framework connected as restricted `af_runtime`)
- `web` (unprivileged Nginx serving the SPA and proxying `/api/v1/*`)

Wait until `api` and `web` report healthy:

```bash
docker compose -p alloyflow-hardened -f docker-compose.hardened.yml ps
```

Open **`http://127.0.0.1:8095/`** and select **Explore live demo**.

## 2. Walk through `AF-1056` (`v1 → v7`)

1. From the work queue, open **`AF-1056`** (or click **Try AF-1056 from v1**). As Buyer at `v1`, closure is waiting on Stores to record the first delivery (`4,500.000 kg` due).
2. Switch persona to **Stores** in the top demo bar and click **Record delivery**:
   - Challan: `TEST-DC-01`, Ticket: `TEST-W-01`, Lot: `TEST-L-01`
   - Declared: `4500`, Gross: `12300`, Tare: `7800` (net **`4,500.000 kg`**) → **`v2`**
3. Switch to **QA** and click **Inspect**:
   - Evidence: `TEST-QC-01`, Accepted: `4400` (rejected **`100.000 kg`**)
   - Rejection code: `Off-grade material`, confirm acknowledgement, add note → **`v3`**
4. Switch to **Buyer**: verify `100.000 kg` outstanding and `1 open case`.
5. Switch to **Stores** and post the replacement delivery:
   - Challan: `TEST-DC-02`, Ticket: `TEST-W-02`, Lot: `TEST-L-02`
   - Declared: `100`, Gross: `3100`, Tare: `3000` (net **`100.000 kg`**) → **`v4`** (awaiting QA)
6. Switch to **QA** and accept **`100`** kg (`TEST-QC-02`) → **`v5`**.
7. Switch to **Buyer**: verify `4,600.000 kg` received, `4,500.000 kg` accepted, `100.000 kg` rejected, `0.000 kg` outstanding — **and `Close order` is still blocked** by the open quality case.
8. Click **Resolve case** (`Replacement received`, evidence `TEST-W-02`) → **`v6`**. Quantities stay unchanged.
9. Click **Close order**, confirm irreversible closure → **`v7`**. Reload the page to verify persistence and all seven audit events.

## 3. Check `AF-1042` (pre-seeded closed order)

In the work queue, change the status filter to **Closed orders** and open **`AF-1042`** (`v8`, `10,100.000 kg` received, `10,000.000 kg` accepted, `100.000 kg` rejected, read-only). Click **Back to work queue** to verify your filter and row focus are preserved.

## 4. Reset, exit, or stop

- Use **Reset** inside the demo bar to restore your isolated synthetic workspace to starting records.
- Use **Exit demo** to deactivate and clear your demo session.
- Stop containers without deleting data:

```bash
docker compose -p alloyflow-hardened -f docker-compose.hardened.yml stop
```
