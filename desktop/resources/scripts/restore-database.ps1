param(
    [Parameter(Mandatory = $true)][string]$PgRestorePath,
    [string]$HostName = '127.0.0.1',
    [int]$Port = 5432,
    [Parameter(Mandatory = $true)][string]$Username,
    [Parameter(Mandatory = $true)][string]$Password,
    [string]$DatabaseName = 'autospare_pos',
    [Parameter(Mandatory = $true)][string]$BackupFile,
    [Parameter(Mandatory = $true)][string]$Confirmation,
    [string]$SafetyBackupDir = ''
)

$ErrorActionPreference = 'Stop'
if ($Confirmation -ne 'RESTORE') {
    throw 'Restore aborted. Pass -Confirmation RESTORE after validating the backup.'
}
if (-not (Test-Path $BackupFile)) {
    throw "Backup file not found: $BackupFile"
}
$pgDumpPath = Join-Path (Split-Path -Parent $PgRestorePath) 'pg_dump.exe'
if (-not (Test-Path $pgDumpPath)) {
    throw "pg_dump.exe not found next to $PgRestorePath"
}
$safetyDir = if ($SafetyBackupDir) { $SafetyBackupDir } else { Split-Path -Parent $BackupFile }
if (-not (Test-Path $safetyDir)) {
    New-Item -ItemType Directory -Path $safetyDir | Out-Null
}
$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$safetyFile = Join-Path $safetyDir "${DatabaseName}_pre_restore_${stamp}.dump"

$env:PGPASSWORD = $Password
try {
    & $PgRestorePath -l $BackupFile | Out-Null
    & $pgDumpPath -h $HostName -p $Port -U $Username -d $DatabaseName -Fc -f $safetyFile
    if ((Get-Item $safetyFile).Length -lt 64) {
        Remove-Item $safetyFile -ErrorAction SilentlyContinue
        throw 'Pre-restore safety backup was empty. Restore aborted.'
    }
    & $PgRestorePath -h $HostName -p $Port -U $Username -d $DatabaseName --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error $BackupFile
    Write-Output "Restore completed for $DatabaseName (safety backup: $safetyFile)"
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
