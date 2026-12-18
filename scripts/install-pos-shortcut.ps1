# Creates or updates the Evercare Autozone desktop shortcut to run the silent POS launcher.
param(
    [string]$ShortcutPath
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$VbsPath = Join-Path $PSScriptRoot 'launch-pos-silent.vbs'

if (-not (Test-Path $VbsPath)) {
    throw "Silent launcher script not found: $VbsPath"
}

if (-not $ShortcutPath) {
    $oneDriveDesktop = 'C:\Users\Dell\OneDrive\Desktop'
    if (Test-Path $oneDriveDesktop) {
        $ShortcutPath = Join-Path $oneDriveDesktop 'Evercare Autozone.lnk'
    } else {
        $ShortcutPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Evercare Autozone.lnk'
    }
}

$EdgeIcon = Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data\Default\Web Applications\_crx__kocpididmghfkpkcipgcboabdknhimao\Evercare Autozone.ico'
$ProjectIcon = Join-Path $Root 'desktop\build\icon.ico'
$IconPath = if (Test-Path $EdgeIcon) { $EdgeIcon } elseif (Test-Path $ProjectIcon) { $ProjectIcon } else { '' }

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$Shortcut.Arguments = "//Nologo `"$VbsPath`""
$Shortcut.WorkingDirectory = $Root
$Shortcut.Description = 'Launch Evercare Autozone POS'
if ($IconPath) {
    $Shortcut.IconLocation = "$IconPath,0"
}
$Shortcut.Save()

Write-Output "SHORTCUT_UPDATED=$ShortcutPath"
Write-Output "TARGET=$($Shortcut.TargetPath) $($Shortcut.Arguments)"
Write-Output "ICON=$($Shortcut.IconLocation)"
