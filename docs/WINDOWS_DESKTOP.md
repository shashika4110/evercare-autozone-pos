# Windows desktop packaging

Build the installer from the project root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows-installer.ps1
```

Output:

`installer-output\Evercare Autozone Setup.exe`

The build copies the production frontend into the Spring Boot JAR, generates a Java 21 runtime with `jlink`, and packages an NSIS installer with electron-builder.

The original development database `autospare_pos` is not dropped, cleaned, or replaced by this build.
