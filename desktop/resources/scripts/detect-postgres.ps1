$ErrorActionPreference = 'Stop'
$candidates = @(
    'C:\Program Files\PostgreSQL\17\bin\psql.exe',
    'C:\Program Files\PostgreSQL\16\bin\psql.exe',
    'C:\Program Files\PostgreSQL\15\bin\psql.exe',
    'C:\Program Files\PostgreSQL\14\bin\psql.exe'
)
foreach ($path in $candidates) {
    if (Test-Path $path) {
        Write-Output $path
        exit 0
    }
}
Write-Error 'PostgreSQL psql.exe was not found in the default installation folders.'
exit 1
