; "Asset Inventory.exe": starts the server in the background (no console window)
; and opens the app in the browser. If it is already running it just opens the browser.
;   (no options)  start + open browser
;   /background   start only (used at Windows sign-in)
;   /stop         stop the running app
Unicode true
!include FileFunc.nsh
Name "Asset Inventory"
OutFile "${STAGE}\Asset Inventory.exe"
Icon "${STAGE}\app.ico"
SilentInstall silent
RequestExecutionLevel user
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Asset Inventory"
VIAddVersionKey "FileDescription" "Asset Inventory"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

Section
  ${GetParameters} $0
  StrCpy $1 "--open"
  ClearErrors
  ${GetOptions} $0 "/background" $2
  IfErrors +2
    StrCpy $1 ""
  ClearErrors
  ${GetOptions} $0 "/stop" $2
  IfErrors +2
    StrCpy $1 "--stop"
  ExecShell "" "$EXEDIR\node\node.exe" '--disable-warning=ExperimentalWarning "$EXEDIR\app\server\index.js" --data-dir "$LOCALAPPDATA\Asset Inventory" $1' SW_HIDE
SectionEnd
