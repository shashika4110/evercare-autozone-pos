# AutoSpare POS

Phase 1 establishes the Java/Spring Boot backend, React/Vite frontend, PostgreSQL database, and health-check flow.

## Architecture

- `backend/`: Java 21, Spring Boot 3, Spring Data JPA, Flyway, PostgreSQL, Spring Security foundation.
- `frontend/`: React and Vite application with authenticated product, customer-account, inventory, billing sales, invoice, dashboard, and report screens.
- `docs/`: project documentation and future module specifications.
- PostgreSQL: local relational database for all application data.

## Prerequisites

- Java 21
- Maven 3.9+
- Node.js 24+
- PostgreSQL 17

## Windows PowerShell setup

```powershell
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

$env:PGPASSWORD = "postgres"
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -h localhost -U postgres -d postgres -c "CREATE DATABASE autospare_pos"
```

Set production credentials with environment variables; do not use the local example password outside development.

## Run backend

```powershell
cd "C:\Users\Dell\OneDrive\Desktop\chiran ayya\backend"
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
C:\Tools\apache-maven-3.9.12\bin\mvn.cmd spring-boot:run
```

Backend endpoints:

- `http://localhost:8080/api/health`
- `http://localhost:8080/actuator/health`

## Run frontend

```powershell
cd "C:\Users\Dell\OneDrive\Desktop\chiran ayya\frontend"
npm run dev
```

Open `http://localhost:5173`.

## Windows desktop installer

The packaged application is built with Electron and NSIS. It does not replace this development workflow.

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows-installer.ps1
```

The installer is written to `installer-output\Evercare Autozone Setup.exe`. See `docs/INSTALLATION.md`, `docs/BACKUP_AND_RESTORE.md`, and `docs/WINDOWS_DESKTOP.md`.

## Run tests

```powershell
cd "C:\Users\Dell\OneDrive\Desktop\chiran ayya\backend"
C:\Tools\apache-maven-3.9.12\bin\mvn.cmd test
```
