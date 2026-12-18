Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
psScript = fso.BuildPath(scriptDir, "launch-pos-browser.ps1")

If Not fso.FileExists(psScript) Then
    MsgBox "Startup script not found:" & vbCrLf & psScript, 16, "Evercare Autozone POS - Startup Failed"
    WScript.Quit 1
End If

cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psScript & """ -ShowErrorDialog"
shell.Run cmd, 0, False
