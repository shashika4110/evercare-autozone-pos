# Evercare Autozone troubleshooting

## The application says PostgreSQL was not found

Install official PostgreSQL 17 64-bit. Confirm this file exists:

`C:\Program Files\PostgreSQL\17\bin\psql.exe`

Do not replace an existing PostgreSQL data directory.

## First-run setup cannot connect

- Confirm the PostgreSQL Windows service is running.
- Use the administrator username and password for that server.
- Confirm the server listens on `127.0.0.1:5432` unless you changed it.

The setup screen will not drop `autospare_pos` if it already exists.

## Login page does not appear

- Open **File → Open logs folder** and read `backend.log`.
- Confirm Java runtime files exist under the install directory `resources/runtime/jre`.
- Confirm nothing else is blocking local port `18080`.

## Authentication fails after moving the computer profile

JWT secrets are stored per Windows user with Data Protection. If the Windows profile is destroyed, complete first-run setup again against the existing database. Existing shop data remains in PostgreSQL.

## Database backup fails

Confirm `pg_dump.exe` exists in the PostgreSQL `bin` folder and that the saved database user can connect to `autospare_pos`.

## Development vs packaged application

Developers should keep using:

- `frontend`: `npm run dev` on port 5173
- `backend`: `mvn spring-boot:run` on port 8080

The desktop application uses profile `desktop` and port `18080`. It does not replace `.env` or the Vite proxy.
