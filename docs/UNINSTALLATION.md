# Evercare Autozone uninstallation guide

Use Windows Settings → Apps → Evercare Autozone → Uninstall, or the uninstaller created by the NSIS setup.

## What is removed

- Application files in the installation directory
- Start Menu and Desktop shortcuts

## What is never removed

- PostgreSQL
- The `autospare_pos` database
- Business records
- Files in `Documents\Evercare Autozone`
- Encrypted desktop configuration in the Windows user profile, unless you delete it yourself

To remove saved application settings after uninstall (optional):

`%APPDATA%\Evercare Autozone`

Do not delete PostgreSQL data directories unless you intend to destroy the shop database.
