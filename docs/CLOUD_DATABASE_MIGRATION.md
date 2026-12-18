# Production Database Backup & Cloud Migration Runbook (`autospare_pos`)

> **Critical Safety Rule:** Never delete, reset, or run automated tests against the local production database `autospare_pos`. Do not migrate production data or switch production traffic without explicit owner approval.

---

## 10-Step Safe Migration Procedure

### Step 1: Take a Complete Local Production Backup
```powershell
$env:PGPASSWORD = "<local-db-password>"
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" `
  -h 127.0.0.1 -p 5432 -U postgres -d autospare_pos `
  -F c -f "C:\Users\Dell\Documents\autospare_pos_pre_cloud_$(Get-Date -Format yyyyMMdd_HHmmss).dump"
```

### Step 2: Verify the Backup
```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" --list "<backup-file.dump>" | Measure-Object -Line
```
Optionally restore into a temporary local database (`autospare_pos_verify`) to confirm zero errors, then drop `autospare_pos_verify`.

### Step 3: Prepare the Cloud PostgreSQL Database
- Provision a private managed PostgreSQL 17 database (public internet access disabled or restricted to backend private network / SSL required).
- Create database `autospare_pos`.

### Step 4: Apply Flyway Migrations V1–V15 Safely
Start the cloud Spring Boot backend once with `SPRING_PROFILES_ACTIVE=cloud` against the empty `autospare_pos` cloud database, or run `flyway:migrate`. Verify `flyway_schema_history` shows `V1` through `V15` with `success = true`.

### Step 5: Migrate Existing Business Records
Restore data-only or full dump from Step 1 into the cloud database (never exposing Postgres publicly without SSL + IP allowlist):
```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" `
  --data-only --disable-triggers -h <cloud-host> -U <cloud-user> -d autospare_pos "<backup-file.dump>"
```
Reset sequences (`invoice_number_seq`, `customers_id_seq`, `sales_id_seq`, `payments_id_seq`, etc.) to `MAX(id)` if needed.

### Step 6–9: Verify Record Counts, Balances, Inventory, Sales & Payments
Run these read-only verification queries on **both** local `autospare_pos` and cloud `autospare_pos` and confirm exact equality:
```sql
SELECT 'customers' AS tbl, COUNT(*), COALESCE(SUM(outstanding_balance), 0) FROM customers
UNION ALL
SELECT 'products', COUNT(*), COALESCE(SUM(current_stock), 0) FROM products
UNION ALL
SELECT 'sales', COUNT(*), COALESCE(SUM(total_amount), 0) FROM sales
UNION ALL
SELECT 'payments', COUNT(*), COALESCE(SUM(amount), 0) FROM payments;
```

### Step 10: Rollback Plan
1. Local `autospare_pos` is never modified during migration.
2. If any issue occurs after cutover, clear `cloudApiUrl` in `%APPDATA%\Evercare Autozone\config.json` (or unset `EVERCARE_CLOUD_API_URL`) to revert the Windows POS immediately to local mode, and take a cloud `pg_dump` before disabling cloud traffic.
