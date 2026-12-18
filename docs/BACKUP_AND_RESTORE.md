# Backup and restore

Backups are stored outside the installation directory:

`Documents\Evercare Autozone\Backups`

Automatic safety backups are stored in:

`Documents\Evercare Autozone\Backups\Automatic`

## Backup from the application

1. Open Evercare Autozone.
2. Choose **File → Backup database…**
3. Keep the `.dump` file on another disk or USB drive as well.

## Restore from the application

Restore never runs automatically.

1. Choose **File → Restore database…**
2. Select a `.dump` file.
3. Confirm twice. The current database is backed up first.
4. Restart when restore completes.

## Command-line scripts

Scripts shipped with the application (also in `desktop/resources/scripts`):

- `detect-postgres.ps1`
- `create-database-if-missing.ps1` — creates `autospare_pos` only if it is missing
- `backup-database.ps1`
- `restore-database.ps1` — requires `-Confirmation RESTORE`

These scripts never drop `autospare_pos` unless you explicitly restore over it with confirmation.
