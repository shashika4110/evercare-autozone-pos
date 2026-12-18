# Launches the packaged Evercare Autozone POS backend using the bundled Microsoft-signed Java 21 runtime
# and opens the installed Microsoft Edge App window at http://127.0.0.1:18081/.
# Uses ONLY autospare_pos_installer_test by default and never modifies autospare_pos.
param(
    [string]$AdminUser = 'postgres',
    [string]$AdminPassword = 'postgres',
    [string]$DatabaseName = 'autospare_pos_installer_test',
    [int]$Port = 18081,
    [switch]$NoBrowser,
    [switch]$ShowErrorDialog,
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'

$LogDir = Join-Path $env:LOCALAPPDATA 'Evercare Autozone Browser Test\logs'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$LauncherLog = Join-Path $LogDir 'launcher.log'
$Log = Join-Path $LogDir 'backend.log'
$ErrLog = Join-Path $LogDir 'backend-err.log'
$PidFile = Join-Path $LogDir 'backend.pid'

function Write-LauncherLog {
    param([string]$Message, [string]$Level = 'INFO')
    $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    Add-Content -Path $LauncherLog -Value "[$stamp] [$Level] $Message" -Encoding UTF8 -ErrorAction SilentlyContinue
}

function Show-StartupError {
    param([string]$Message)
    Write-LauncherLog -Message $Message -Level 'ERROR'
    if ($ShowErrorDialog) {
        try {
            Add-Type -AssemblyName System.Windows.Forms
            $text = "$Message`n`nLogs: $LogDir"
            [System.Windows.Forms.MessageBox]::Show(
                $text,
                'Evercare Autozone POS - Startup Failed',
                [System.Windows.Forms.MessageBoxButtons]::OK,
                [System.Windows.Forms.MessageBoxIcon]::Error
            ) | Out-Null
        } catch {
            # Fallback if WinForms is unavailable
            Write-Error $Message
        }
    }
}

function Test-HealthEndpoint {
    param([string]$Url)
    try {
        $resp = Invoke-WebRequest -Uri "${Url}api/health" -UseBasicParsing -TimeoutSec 2
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Get-BackendProcesses {
    Get-CimInstance Win32_Process -Filter "Name = 'java.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match 'evercare-autozone\.jar' }
}

function Test-TcpPortOpen {
    param([string]$HostName = '127.0.0.1', [int]$TargetPort, [int]$TimeoutMs = 1000)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect($HostName, $TargetPort, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
            return $false
        }
        $client.EndConnect($iar)
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Ensure-PostgreSql17Running {
    # Check if PostgreSQL 17 service exists
    $pgService = Get-Service -Name 'postgresql-x64-17' -ErrorAction SilentlyContinue
    if (-not $pgService) {
        $pgService = Get-Service -Name '*postgres*' -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '17' -or $_.DisplayName -match '17' } |
            Select-Object -First 1
    }

    if ($pgService) {
        if ($pgService.Status -ne [System.ServiceProcess.ServiceControllerStatus]::Running) {
            Write-LauncherLog "PostgreSQL service '$($pgService.Name)' status is $($pgService.Status). Attempting to start..."
            $startedDirect = $false
            try {
                Start-Service -Name $pgService.Name -ErrorAction Stop
                $startedDirect = $true
            } catch {
                Write-LauncherLog "Direct Start-Service failed ($($_.Exception.Message)). Requesting elevation..." 'WARN'
            }

            if (-not $startedDirect) {
                try {
                    $elevated = Start-Process -FilePath 'powershell.exe' `
                        -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-Command', "Start-Service -Name '$($pgService.Name)'") `
                        -Verb RunAs -Wait -PassThru -ErrorAction Stop
                    if ($elevated.ExitCode -ne 0) {
                        throw "Elevated service start exited with code $($elevated.ExitCode)."
                    }
                } catch {
                    throw "PostgreSQL 17 service ($($pgService.Name)) is stopped and could not be started automatically. Please start the service or allow administrator permission when prompted. Details: $($_.Exception.Message)"
                }
            }

            $pgService.Refresh()
            try {
                $pgService.WaitForStatus([System.ServiceProcess.ServiceControllerStatus]::Running, [TimeSpan]::FromSeconds(30))
            } catch {
                throw "PostgreSQL 17 service ($($pgService.Name)) did not reach Running state within 30 seconds."
            }
            Write-LauncherLog "PostgreSQL service '$($pgService.Name)' is now Running."
        } else {
            Write-LauncherLog "PostgreSQL service '$($pgService.Name)' is already Running."
        }
    } else {
        Write-LauncherLog 'PostgreSQL 17 Windows service not found; checking TCP port 5432.' 'WARN'
    }

    # Wait until PostgreSQL accepts TCP connections on 127.0.0.1:5432
    $pgReady = $false
    for ($i = 0; $i -lt 20; $i++) {
        if (Test-TcpPortOpen -HostName '127.0.0.1' -TargetPort 5432 -TimeoutMs 1000) {
            $pgReady = $true
            break
        }
        Start-Sleep -Milliseconds 500
    }
    if (-not $pgReady) {
        throw 'PostgreSQL 17 is not accepting connections on 127.0.0.1:5432. Verify the postgresql-x64-17 service is running.'
    }
}

function Open-PosEdgeApp {
    param([string]$Url)

    $EdgeProxyCandidates = @(
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge_proxy.exe',
        'C:\Program Files\Microsoft\Edge\Application\msedge_proxy.exe'
    )
    $EdgeProxy = $EdgeProxyCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    $EdgeAppId = 'kocpididmghfkpkcipgcboabdknhimao'
    $EdgeAppDir = Join-Path $env:LOCALAPPDATA "Microsoft\Edge\User Data\Default\Web Applications\_crx__$EdgeAppId"

    if ($EdgeProxy -and (Test-Path $EdgeAppDir)) {
        Write-LauncherLog "Opening installed Microsoft Edge App ($EdgeAppId) at $Url"
        Start-Process -FilePath $EdgeProxy -ArgumentList @(
            '--profile-directory=Default',
            "--app-id=$EdgeAppId",
            "--app-url=$Url",
            '--app-launch-source=4'
        ) | Out-Null
        return
    }

    $Edge = @(
        'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1

    if ($Edge) {
        Write-LauncherLog "Opening Microsoft Edge app window at $Url"
        Start-Process -FilePath $Edge -ArgumentList @("--app=$Url") | Out-Null
    } else {
        Write-LauncherLog "Microsoft Edge not found; opening default browser at $Url" 'WARN'
        Start-Process $Url | Out-Null
    }
}

try {
    if ($DatabaseName -eq 'autospare_pos') {
        throw 'Refusing to launch browser test mode against production database autospare_pos.'
    }

    if ($Stop) {
        $running = @(Get-BackendProcesses)
        if ($running.Count -eq 0) {
            Write-Output 'NO_BACKEND_RUNNING'
        } else {
            foreach ($p in $running) {
                Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
                Write-Output "STOPPED_PID=$($p.ProcessId)"
            }
        }
        Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
        exit 0
    }

    $Root = Split-Path -Parent $PSScriptRoot
    $JarCandidates = @(
        (Join-Path $Root 'installer-output\win-unpacked\resources\backend\evercare-autozone.jar'),
        (Join-Path $Root 'desktop\resources\backend\evercare-autozone.jar')
    )
    $JavaCandidates = @(
        (Join-Path $Root 'installer-output\win-unpacked\resources\runtime\jre\bin\java.exe'),
        (Join-Path $Root 'desktop\resources\runtime\jre\bin\java.exe')
    )
    $PsqlCandidates = @(
        'C:\Program Files\PostgreSQL\17\bin\psql.exe',
        'C:\Program Files\PostgreSQL\16\bin\psql.exe',
        'C:\Program Files\PostgreSQL\15\bin\psql.exe',
        'C:\Program Files\PostgreSQL\14\bin\psql.exe'
    )

    $Jar = $JarCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    $Java = $JavaCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    $Psql = $PsqlCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $Psql) {
        $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
        if ($cmd) { $Psql = $cmd.Source }
    }

    if (-not $Jar) { throw 'Packaged backend JAR (evercare-autozone.jar) was not found.' }
    if (-not $Java) { throw 'Bundled Java 21 runtime (java.exe) was not found.' }
    if (-not $Psql) { throw 'PostgreSQL 17 psql.exe was not found.' }

    $Url = "http://127.0.0.1:$Port/"

    # Serialize concurrent shortcut clicks using a named Windows Mutex
    $mutexCreated = $false
    $mutex = New-Object System.Threading.Mutex($false, 'Local\EvercareAutozonePosLauncher', [ref]$mutexCreated)
    $acquired = $false
    try {
        try {
            $acquired = $mutex.WaitOne([TimeSpan]::FromSeconds(95))
        } catch [System.Threading.AbandonedMutexException] {
            $acquired = $true
        }
        if (-not $acquired) {
            throw 'Another Evercare Autozone POS startup is still in progress and timed out. Please try again.'
        }

        # 1 & 2. Check PostgreSQL 17 and start if stopped
        Ensure-PostgreSql17Running

        # 4. Ensure test database exists without modifying any existing data
        $env:PGPASSWORD = $AdminPassword
        try {
            $exists = & $Psql -h 127.0.0.1 -U $AdminUser -d postgres -t -A -c "SELECT 1 FROM pg_database WHERE datname = '$DatabaseName'"
            if ($LASTEXITCODE -ne 0) {
                throw "Failed to connect to PostgreSQL 17 as '$AdminUser' to verify database '$DatabaseName'."
            }
            if ($exists -ne '1') {
                Write-LauncherLog "Creating test database '$DatabaseName'..."
                & $Psql -h 127.0.0.1 -U $AdminUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$DatabaseName`" ENCODING 'UTF8'"
                if ($LASTEXITCODE -ne 0) {
                    throw "Failed to create database '$DatabaseName'."
                }
            }
        } finally {
            Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        }

        # 5 & 7. Check if backend is already healthy or already starting
        $alreadyHealthy = Test-HealthEndpoint -Url $Url
        if (-not $alreadyHealthy) {
            $existingBackend = @(Get-BackendProcesses)
            if ($existingBackend.Count -gt 0) {
                Write-LauncherLog "Found existing backend process (PID $($existingBackend[0].ProcessId)); waiting for health endpoint..."
                $ok = $false
                for ($i = 0; $i -lt 60; $i++) {
                    Start-Sleep -Seconds 1
                    if (Test-HealthEndpoint -Url $Url) {
                        $ok = $true
                        break
                    }
                    $stillUp = Get-Process -Id $existingBackend[0].ProcessId -ErrorAction SilentlyContinue
                    if (-not $stillUp) {
                        break
                    }
                }
                if ($ok) {
                    $alreadyHealthy = $true
                }
            }
        }

        if (-not $alreadyHealthy) {
            # Check if another unrelated process is occupying the port
            $portListeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
            if ($portListeners) {
                $ownerPid = ($portListeners | Select-Object -First 1).OwningProcess
                $ownerProc = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
                $ownerName = if ($ownerProc) { $ownerProc.ProcessName } else { "PID $ownerPid" }
                throw "Port $Port is already in use by '$ownerName' (PID $ownerPid), and the POS health endpoint did not respond."
            }

            # 3. Start packaged Spring Boot backend using bundled Java 21
            $env:DB_URL = "jdbc:postgresql://127.0.0.1:5432/$DatabaseName"
            $env:DB_USERNAME = $AdminUser
            $env:DB_PASSWORD = $AdminPassword
            $env:JWT_SECRET = 'desktop-local-browser-test-secret-at-least-32-chars'
            $env:SERVER_PORT = "$Port"

            Write-LauncherLog "Starting Evercare Autozone backend on port $Port using database '$DatabaseName'..."
            $Proc = Start-Process -FilePath $Java `
                -ArgumentList @('-Xms256m', '-Xmx1024m', '-jar', "`"$Jar`"", '--spring.profiles.active=desktop') `
                -PassThru -WindowStyle Hidden `
                -RedirectStandardOutput $Log -RedirectStandardError $ErrLog
            Set-Content -Path $PidFile -Value $Proc.Id -Encoding ASCII -ErrorAction SilentlyContinue

            $ok = $false
            for ($i = 0; $i -lt 90; $i++) {
                Start-Sleep -Seconds 1
                if (Test-HealthEndpoint -Url $Url) {
                    $ok = $true
                    break
                }
                if ($Proc.HasExited) {
                    throw "The Evercare Autozone backend exited unexpectedly (exit code $($Proc.ExitCode)). Check $Log and $ErrLog."
                }
            }
            if (-not $ok) {
                throw "The Evercare Autozone backend did not respond at ${Url}api/health within 90 seconds. Check $Log."
            }
            Write-LauncherLog "Backend started successfully (PID=$($Proc.Id))."
            Write-Output "STARTED_PID=$($Proc.Id) URL=$Url DATABASE=$DatabaseName"
        } else {
            Write-LauncherLog "Backend already running and healthy at $Url."
            Write-Output "ALREADY_RUNNING URL=$Url DATABASE=$DatabaseName"
        }
    } finally {
        if ($acquired) {
            $mutex.ReleaseMutex()
        }
        $mutex.Dispose()
    }

    # 6. Open POS in installed Microsoft Edge App window
    if (-not $NoBrowser) {
        Open-PosEdgeApp -Url $Url
    }
} catch {
    $errMsg = $_.Exception.Message
    Show-StartupError -Message $errMsg
    Write-Error $errMsg
    exit 1
}
