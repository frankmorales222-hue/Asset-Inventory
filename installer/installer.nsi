; Asset Inventory Setup: per-user install (no admin rights needed).
; Program: %LOCALAPPDATA%\Programs\Asset Inventory   Data: %LOCALAPPDATA%\Asset Inventory
Unicode true
!include MUI2.nsh
!include FileFunc.nsh

!define APP "Asset Inventory"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AssetInventory"
!define DATA "$LOCALAPPDATA\Asset Inventory"

Name "${APP}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APP} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "${STAGE}\app.ico"
!define MUI_UNICON "${STAGE}\app.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "This installs ${APP} on this computer.$\r$\n$\r$\nEverything it needs is included. Your inventory is stored on this PC in your user folder, and it is kept when you update or uninstall the app.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP}.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open ${APP} now"
!define MUI_FINISHPAGE_TEXT "${APP} is installed.$\r$\n$\r$\nOpen it any time from the Start menu or the desktop. It opens in your web browser at http://localhost:5180. The first time, you create the admin account."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro StopApp
  IfFileExists "$INSTDIR\node\node.exe" 0 +3
    nsExec::Exec '"$INSTDIR\node\node.exe" --disable-warning=ExperimentalWarning "$INSTDIR\app\server\index.js" --data-dir "${DATA}" --stop'
    Pop $0
  Sleep 800
!macroend

Section "${APP} (required)" SecMain
  SectionIn RO
  !insertmacro StopApp
  ; Replace the program files on update; the data folder is separate and untouched.
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\node"
  SetOutPath "$INSTDIR"
  File "${STAGE}\${APP}.exe"
  File "${STAGE}\app.ico"
  File /r "${STAGE}\node"
  File /r "${STAGE}\app"

  CreateDirectory "${DATA}"
  IfFileExists "${DATA}\.env" +2
    CopyFiles /SILENT "$INSTDIR\app\.env.example" "${DATA}\.env"

  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${APP}.exe" "" "$INSTDIR\app.ico"
  CreateShortcut "$SMPROGRAMS\${APP}\Stop ${APP}.lnk" "$INSTDIR\${APP}.exe" "/stop" "$INSTDIR\app.ico"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP} data and settings.lnk" "${DATA}"
  CreateShortcut "$SMPROGRAMS\${APP}\Uninstall ${APP}.lnk" "$INSTDIR\Uninstall.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${APP}.exe" "" "$INSTDIR\app.ico"
SectionEnd

Section "Start in the background when I sign in to Windows" SecStartup
  CreateShortcut "$SMSTARTUP\${APP}.lnk" "$INSTDIR\${APP}.exe" "/background" "$INSTDIR\app.ico"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "The app and everything it needs to run."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "Put an ${APP} icon on the desktop."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecStartup} "Keeps the app running so it's ready right away, and so the daily email reminders go out."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  !insertmacro StopApp
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMSTARTUP\${APP}.lnk"
  RMDir /r "$SMPROGRAMS\${APP}"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\node"
  Delete "$INSTDIR\${APP}.exe"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your inventory data?$\r$\n$\r$\nChoose No to keep it (${DATA}). It will be used again if you reinstall." /SD IDNO IDNO keep
    RMDir /r "${DATA}"
  keep:
SectionEnd
