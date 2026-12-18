param(
    [Parameter(Mandatory = $true)][string]$PgDumpPath,
    [string]$HostName = '127.0.0.1',
    [int]$Port = 5432,
    [Parameter(Mandatory = $true)][string]$Username,
    [Parameter(Mandatory = $true)][string]$Password,
    [string]$DatabaseName = 'autospare_pos',
    [Parameter(Mandatory = $true)][string]$OutputFile
)

$ErrorActionPreference = 'Stop'
$directory = Split-Path -Parent $OutputFile
if (-not (Test-Path $directory)) {
    New-Item -ItemType Directory -Path $directory | Out-Null
}
$env:PGPASSWORD = $Password
try {
    & $PgDumpPath -h $HostName -p $Port -U $Username -d $DatabaseName -Fc -f $OutputFile
    if ((Get-Item $OutputFile).Length -lt 64) {
        throw 'Backup file is too small and may be invalid.'
    }
    Write-Output $OutputFile
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
