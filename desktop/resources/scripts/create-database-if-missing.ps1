param(
    [Parameter(Mandatory = $true)][string]$PsqlPath,
    [string]$HostName = '127.0.0.1',
    [int]$Port = 5432,
    [string]$AdminUser = 'postgres',
    [Parameter(Mandatory = $true)][string]$AdminPassword,
    [string]$DatabaseName = 'autospare_pos'
)

$ErrorActionPreference = 'Stop'
$env:PGPASSWORD = $AdminPassword
try {
    $exists = & $PsqlPath -h $HostName -p $Port -U $AdminUser -d postgres -t -A -c "SELECT 1 FROM pg_database WHERE datname = '$DatabaseName'"
    if ($exists -eq '1') {
        Write-Output "Database $DatabaseName already exists and will not be modified."
        exit 0
    }
    & $PsqlPath -h $HostName -p $Port -U $AdminUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$DatabaseName`" ENCODING 'UTF8'"
    Write-Output "Created empty database $DatabaseName."
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
