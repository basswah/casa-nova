param([Parameter(Mandatory)][string]$Container)
$ErrorActionPreference = 'Stop'
if ($Container -notmatch '^casa-nova-sql-audit-[a-f0-9]{8}$') {
  throw 'Expected a disposable casa-nova-sql-audit container.'
}
$info = (docker inspect $Container | ConvertFrom-Json)[0]
if ($LASTEXITCODE -ne 0 -or $info.HostConfig.NetworkMode -ne 'none' -or
    !$info.HostConfig.Tmpfs.'/var/lib/postgresql/data' -or
    @($info.Mounts | Where-Object Type -ne 'tmpfs').Count -gt 0) {
  throw 'The container must have no network or shared mounts and use PostgreSQL tmpfs.'
}
$root = Split-Path -Parent $PSScriptRoot
function Invoke-AuditSql([string]$Sql) {
  $result = $Sql | docker exec -i $Container psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -f - 2>&1
  if ($LASTEXITCODE -ne 0) {
    $diagnostics = $result | Select-String 'Running audit|Running migration|ERROR:|CONTEXT:'
    throw (($diagnostics | Out-String) + ($result | Select-Object -Last 14 | Out-String))
  }
  return $result
}
$empty = Invoke-AuditSql "SELECT to_regclass('public.products') IS NULL AS empty;"
if (($empty -join "`n") -notmatch '\bt\b') { throw 'Expected a fresh database.' }
$grant = "GRANT USAGE,CREATE ON SCHEMA storage TO postgres;" |
  docker exec -i $Container psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 2>&1
if ($LASTEXITCODE -ne 0) { throw ($grant | Out-String) }
$null = Invoke-AuditSql @'
CREATE TABLE IF NOT EXISTS storage.buckets(id text PRIMARY KEY, name text, public boolean);
CREATE TABLE IF NOT EXISTS storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
'@
$migrations = foreach ($file in (Get-ChildItem (Join-Path $root 'supabase/migrations') -File -Filter '*.sql' | Sort-Object Name)) {
  "\echo Running migration $($file.Name)`nBEGIN;`n$([IO.File]::ReadAllText($file.FullName))`nCOMMIT;"
}
$migrationResult = Invoke-AuditSql ($migrations -join "`n")
$migrationResult | Where-Object { $_ -match '^Running migration ' } | Write-Output
$testNames = @('role_access','reporting','purchase_retries','purchase_status','product_catalog_permissions',
  'consignment_history','pending_operation_status','profile_policy','legacy_sale_wrapper','data_audit_stage3',
  'security_permissions_regression','money_ledger_regression','admin_account_reconciliation','dual_currency_store_day',
  'report_activity','consignment_review','product_opening_stock','supplier_references','guarded_transactions','purchase_item_name_snapshot','settings_validation')
$suite = "BEGIN;`nSET LOCAL lock_timeout='5s';`nSET LOCAL statement_timeout='45s';`n"
foreach ($name in $testNames) {
  $suite += "`nSELECT 'Running audit $name';`n" + [IO.File]::ReadAllText((Join-Path $root "supabase/tests/$name.sql")) + "`n"
}
$result = Invoke-AuditSql ($suite + "`nROLLBACK;")
$result | Where-Object { $_ -match 'header_usd|remaining_line_usd|0\.34|inventory_movement_rows' } | Write-Output
$rate = [IO.File]::ReadAllText((Join-Path $root 'supabase/tests/exchange_rate.sql'))
$null = Invoke-AuditSql "BEGIN;`nSET LOCAL statement_timeout='45s';`n$rate`nROLLBACK;"
Write-Output 'All rollback-only SQL suites passed.'
