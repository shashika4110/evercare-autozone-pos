# Evercare Autozone installation guide

The Windows installer is:

`installer-output/Evercare Autozone Setup.exe`

## What the installer includes

- Evercare Autozone desktop application (Electron)
- Production React user interface
- Spring Boot application server (executable JAR)
- A bundled Java 21 runtime
- Database setup, backup, and restore helpers

The installer does **not** include Node.js, Maven, VS Code, Cursor, or application source code.

## PostgreSQL

Evercare Autozone stores business data in PostgreSQL database `autospare_pos`.

PostgreSQL is not bundled inside the application installer. That avoids replacing an existing PostgreSQL service or data directory.

Install official 64-bit PostgreSQL 17 if this computer does not already have PostgreSQL 14 or newer. If PostgreSQL is already installed, leave it unchanged.

## Install the application

1. Install or confirm PostgreSQL 17 (or an existing compatible PostgreSQL server).
2. Run `Evercare Autozone Setup.exe`.
3. Choose the installation folder (default is Program Files).
4. Finish the installer and start Evercare Autozone.
5. Complete first-run setup:
   - Enter the PostgreSQL administrator username and password.
   - If `autospare_pos` already exists, it is preserved.
   - If it does not exist, an empty database is created. Flyway then applies schema migrations only.
6. Create the owner account on the login screen if this is a new database.

Database passwords and the JWT signing secret are stored with Windows Data Protection in the current Windows user profile. They are not written into the installer or into source code.

## Upgrades

Installing a newer build over an existing installation keeps PostgreSQL data in place. Before a version change, the application creates a safety backup under:

`Documents\Evercare Autozone\Backups\Automatic`

Uninstalling the application does not delete PostgreSQL, `autospare_pos`, or those backups.
