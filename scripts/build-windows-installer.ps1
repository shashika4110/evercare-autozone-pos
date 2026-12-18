# Builds Evercare Autozone Setup.exe without touching the existing autospare_pos database.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Resolve-JavaHome {
    $candidates = @(
        $env:JAVA_HOME,
        'C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot',
        'C:\Program Files\Microsoft\jdk-21.0.9.10-hotspot',
        'C:\Program Files\Eclipse Adoptium\jdk-21.0.9.10-hotspot'
    ) | Where-Object { $_ }
    foreach ($candidate in $candidates) {
        if (Test-Path (Join-Path $candidate 'bin\java.exe')) {
            return $candidate
        }
    }
    throw 'Java 21 was not found. Set JAVA_HOME to a JDK 21 installation.'
}

function Resolve-Maven {
    $candidates = @(
        'C:\Tools\apache-maven-3.9.12\bin\mvn.cmd',
        'C:\Tools\apache-maven-3.9.11\bin\mvn.cmd',
        'mvn.cmd'
    )
    foreach ($candidate in $candidates) {
        if ($candidate -eq 'mvn.cmd') {
            $cmd = Get-Command mvn.cmd -ErrorAction SilentlyContinue
            if ($cmd) { return $cmd.Source }
        } elseif (Test-Path $candidate) {
            return $candidate
        }
    }
    throw 'Maven was not found. Install Maven 3.9+ or update this script.'
}

$env:JAVA_HOME = Resolve-JavaHome
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
$Mvn = Resolve-Maven

Write-Host "JAVA_HOME=$env:JAVA_HOME"
Write-Host "Maven=$Mvn"

$LogoJpg = Join-Path $Root 'frontend\public\evercare-autozone-logo.jpg'
$LogoPng = Join-Path $Root 'frontend\public\evercare-autozone-logo.png'
if (-not (Test-Path $LogoJpg) -or -not (Test-Path $LogoPng)) {
    throw 'Existing company logo files were not found in frontend/public.'
}

Write-Host 'Building React production frontend...'
Push-Location (Join-Path $Root 'frontend')
if (-not (Test-Path 'node_modules')) {
    npm install
}
npm run build
if (-not (Test-Path 'dist\index.html')) {
    throw 'Frontend production build did not produce dist/index.html'
}
if (-not (Test-Path 'dist\evercare-autozone-logo.jpg')) {
    throw 'Frontend production build is missing the company logo.'
}
Pop-Location

$RuntimeDir = Join-Path $Root 'desktop\resources\runtime\jre'
if (Test-Path $RuntimeDir) {
    Remove-Item -Recurse -Force $RuntimeDir
}
New-Item -ItemType Directory -Path (Split-Path $RuntimeDir) -Force | Out-Null

$Jlink = Join-Path $env:JAVA_HOME 'bin\jlink.exe'
$Modules = @(
    'java.base', 'java.compiler', 'java.datatransfer', 'java.desktop', 'java.instrument',
    'java.logging', 'java.management', 'java.management.rmi', 'java.naming', 'java.net.http',
    'java.prefs', 'java.rmi', 'java.scripting', 'java.security.jgss', 'java.security.sasl',
    'java.sql', 'java.transaction.xa', 'java.xml', 'jdk.charsets', 'jdk.crypto.cryptoki',
    'jdk.crypto.ec', 'jdk.localedata', 'jdk.management', 'jdk.management.agent',
    'jdk.net', 'jdk.unsupported', 'jdk.xml.dom', 'jdk.zipfs'
) -join ','

Write-Host 'Packaging Java 21 runtime with jlink...'
& $Jlink --add-modules $Modules --strip-debug --no-header-files --no-man-pages --compress=2 --output $RuntimeDir
if (-not (Test-Path (Join-Path $RuntimeDir 'bin\java.exe'))) {
    throw 'jlink did not produce java.exe'
}

Write-Host 'Packaging Spring Boot executable JAR with production frontend...'
Push-Location (Join-Path $Root 'backend')
& $Mvn -q -Pwith-frontend -DskipTests package
$JarSource = Get-ChildItem 'target' -Filter '*.jar' | Where-Object { $_.Name -notmatch 'original' } | Select-Object -First 1
if (-not $JarSource) {
    throw 'Spring Boot JAR was not created.'
}
Pop-Location

$BackendDir = Join-Path $Root 'desktop\resources\backend'
New-Item -ItemType Directory -Path $BackendDir -Force | Out-Null
Copy-Item $JarSource.FullName (Join-Path $BackendDir 'evercare-autozone.jar') -Force

Add-Type -AssemblyName System.IO.Compression.FileSystem
$Jar = [System.IO.Compression.ZipFile]::OpenRead((Join-Path $BackendDir 'evercare-autozone.jar'))
try {
    $hasIndex = $Jar.Entries | Where-Object { $_.FullName -eq 'BOOT-INF/classes/static/index.html' }
    if (-not $hasIndex) {
        throw 'The packaged JAR does not contain the React production index.html.'
    }
}
finally {
    $Jar.Dispose()
}

Write-Host 'Installing Electron packaging tools...'
Push-Location (Join-Path $Root 'desktop')
if (-not (Test-Path 'node_modules')) {
    npm install
}
node scripts/build-icon.mjs
if (-not (Test-Path 'build\icon.ico')) {
    throw 'Application icon was not generated from the company logo.'
}

Write-Host 'Generating NSIS installer...'
npx electron-builder --win nsis --x64
Pop-Location

$Installer = Join-Path $Root 'installer-output\Evercare Autozone Setup.exe'
if (-not (Test-Path $Installer)) {
    $found = Get-ChildItem (Join-Path $Root 'installer-output') -Filter '*.exe' -ErrorAction SilentlyContinue
    if ($found) {
        throw "Installer was generated as $($found.Name), expected Evercare Autozone Setup.exe"
    }
    throw 'Installer was not generated.'
}

$Size = (Get-Item $Installer).Length
Write-Host "Installer ready: $Installer ($Size bytes)"
