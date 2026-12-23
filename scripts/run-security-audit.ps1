param([Parameter(Mandatory)][string]$Container)
$ErrorActionPreference = 'Stop'
if ($Container -notmatch '^casa-nova-sql-audit-[a-f0-9]{8}$') { throw 'Expected a disposable audit container.' }
$info = (docker inspect $Container | ConvertFrom-Json)[0]
if ($LASTEXITCODE -ne 0 -or $info.HostConfig.NetworkMode -ne 'none' -or
    !$info.HostConfig.Tmpfs.'/var/lib/postgresql/data' -or
    @($info.Mounts | Where-Object Type -ne 'tmpfs').Count -gt 0) {
  throw 'Expected an isolated container without shared mounts.'
}
$root = Split-Path -Parent $PSScriptRoot
$suite = "BEGIN;`nSET LOCAL lock_timeout='5s';`nSET LOCAL statement_timeout='45s';`n"
foreach ($name in @('role_access','security_permissions_regression')) {
  $suite += [IO.File]::ReadAllText((Join-Path $root "supabase/tests/$name.sql")) + "`n"
}
$suite += "ROLLBACK;`n"
$result = $suite | docker exec -i $Container psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -f - 2>&1
if ($LASTEXITCODE -ne 0) { throw ($result | Select-Object -Last 20 | Out-String) }
$result | Where-Object { $_ -match 'AUDIT|ROLLBACK' } | Write-Output
Write-Output 'Rollback-only security regression tests passed.'
