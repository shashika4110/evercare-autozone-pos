# Starts the packaged JAR against a temporary database. Never uses autospare_pos for writes.
param(
    [string]$AdminUser = 'postgres',
    [string]$AdminPassword = 'postgres',
    [string]$TestDatabase = 'autospare_pos_installer_test'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$Jar = Join-Path $Root 'desktop\resources\backend\evercare-autozone.jar'
$Java = Join-Path $Root 'desktop\resources\runtime\jre\bin\java.exe'
if (-not (Test-Path $Jar)) { throw "Missing JAR: $Jar" }
if (-not (Test-Path $Java)) { throw "Missing Java runtime: $Java" }
if (-not (Test-Path $Psql)) { throw "Missing psql: $Psql" }

$env:PGPASSWORD = $AdminPassword
try {
    $exists = & $Psql -h 127.0.0.1 -U $AdminUser -d postgres -t -A -c "SELECT 1 FROM pg_database WHERE datname = '$TestDatabase'"
    if ($exists -ne '1') {
        & $Psql -h 127.0.0.1 -U $AdminUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$TestDatabase`" ENCODING 'UTF8'"
    }
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

$env:DB_URL = "jdbc:postgresql://127.0.0.1:5432/$TestDatabase"
$env:DB_USERNAME = $AdminUser
$env:DB_PASSWORD = $AdminPassword
$env:JWT_SECRET = 'desktop-verify-secret-must-be-at-least-32-chars'
$env:SERVER_PORT = '18081'

$Log = Join-Path $env:TEMP 'evercare-backend-verify.log'
$ErrLog = Join-Path $env:TEMP 'evercare-backend-verify-err.log'
$Proc = Start-Process -FilePath $Java -ArgumentList @('-jar', "`"$Jar`"", '--spring.profiles.active=desktop') -PassThru -WindowStyle Hidden -RedirectStandardOutput $Log -RedirectStandardError $ErrLog
try {
    $ok = $false
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 2
        try {
            $response = Invoke-WebRequest -Uri 'http://127.0.0.1:18081/api/health' -UseBasicParsing -TimeoutSec 3
            if ($response.StatusCode -eq 200) {
                $ok = $true
                break
            }
        } catch {
            if ($Proc.HasExited) {
                throw "Backend exited early. Log:`n$(Get-Content $Log -Raw -ErrorAction SilentlyContinue)`nErr:`n$(Get-Content $ErrLog -Raw -ErrorAction SilentlyContinue)"
            }
        }
    }
    if (-not $ok) {
        throw "Health check did not succeed. Log:`n$(Get-Content $Log -Raw)"
    }
    $page = Invoke-WebRequest -Uri 'http://127.0.0.1:18081/' -UseBasicParsing -TimeoutSec 10
    if ($page.Content -notmatch 'Evercare Autozone') {
        throw 'Login page did not contain Evercare Autozone branding.'
    }
    $setup = Invoke-WebRequest -Uri 'http://127.0.0.1:18081/api/auth/setup-required' -UseBasicParsing -TimeoutSec 10
    Write-Output "HEALTH_OK PAGE_OK SETUP=$($setup.Content)"
}
finally {
    if (-not $Proc.HasExited) {
        Stop-Process -Id $Proc.Id -Force
    }
}
