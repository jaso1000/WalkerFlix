; WalkerFlix Server - Windows installer (NSIS 3), beta. Built by scripts/build-windows-installer.sh, which stages:
;   ${STAGE}\app\                    the server (dist\, node_modules\, package.json) + public\ (the web app)
;   ${STAGE}\node\node.exe           its own Node: nothing needs to be installed first
;   ${STAGE}\ffmpeg\                 ffmpeg.exe, ffprobe.exe and their licence
;   ${STAGE}\infinidysk\             InfiniDysk for Windows (windows/infinidysk/), its licence and its own WinSW
;   ${STAGE}\update\update.ps1       Settings > Admin > Update
;   ${STAGE}\WalkerFlixService.exe    WinSW, which runs it as a service
;   ${STAGE}\LICENSE
;
; On the computer:
;   C:\Program Files\WalkerFlix Server\   the program, replaced whole by an update
;   C:\ProgramData\WalkerFlix\            settings, key and logs: never touched by an update, and kept
;                                         on uninstall unless asked
;   C:\ProgramData\WalkerFlix InfiniDysk\  the same for InfiniDysk, with the key WalkerFlix opens it with
;
; The service runs as its own account (NT SERVICE\WalkerFlix), as it reads files from the internet: it can
; write to its data folder and the folders chosen for "Keep on server", and nothing else. It can't change its
; own program, so updating is a scheduled task that runs as SYSTEM, which it may start and nothing more.
; InfiniDysk is a second service with an account of its own (NT SERVICE\WalkerFlixInfiniDysk), which can only
; write to its own data folder. Only this computer can reach it: WalkerFlix passes films on to everyone else.
;
; Silent install:   WalkerFlix-Server-Setup.exe /S [/PORT=3001] [/INFINIDYSK=yes|no] [/MOVIES="D:\My movies"] [/TV=D:\TV] [/BACKUPS=E:\Backups] [/D=C:\path]   (/D last)
; Silent uninstall: uninstall.exe /S [/PURGE]   (/PURGE also deletes the data folders)

Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"

!ifndef VERSION
  !error "Pass -DVERSION=x.y.z"
!endif
!ifndef STAGE
  !error "Pass -DSTAGE=<staging dir>"
!endif
!ifndef OUTFILE
  !error "Pass -DOUTFILE=<installer path>"
!endif

!define APPNAME "WalkerFlix Server"
!define SERVICE_ID "WalkerFlix"
; NT SERVICE\WalkerFlix. Worked out from the name, so it's the same everywhere.
!define SERVICE_SID "S-1-5-80-3529651446-3010604706-3626100938-2708697853-2246316186"
!define IDYSK_ID "WalkerFlixInfiniDysk"
!define IDYSK_SID "S-1-5-80-95596759-1113263861-3836093484-1673107532-3057381808"
!define TASK "WalkerFlix Server Update"
!define REGKEY "Software\WalkerFlix Server"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\WalkerFlixServer"
!define FWRULE "WalkerFlix Server"
!define DEFAULT_PORT "3001"

Name "${APPNAME} (beta)"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\WalkerFlix Server"
RequestExecutionLevel admin
!ifdef QUICK
  SetCompressor zlib
!else
  SetCompressor /SOLID lzma
!endif
; A file that can't be replaced stops the install, rather than leaving half of each version.
AllowSkipFiles off
ManifestDPIAware true
BrandingText "WalkerFlix ${VERSION} beta"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${APPNAME} Setup"
VIAddVersionKey "CompanyName" "WalkerFlix"
VIAddVersionKey "LegalCopyright" "MIT License"

!ifdef ICON
  !define MUI_ICON "${ICON}"
  !define MUI_UNICON "${ICON}"
!endif
!define MUI_ABORTWARNING

Var Port
Var PortField
Var DataDir
Var Movies
Var TV
Var MoviesField
Var Backups
Var BackupsField
Var TVField
Var PrevInstallDir
Var Idysk ; "1": InfiniDysk is installed here too
Var IdyskPort
Var IdyskDir
Var IdyskHere

!define MUI_WELCOMEPAGE_TEXT "This installs ${APPNAME} ${VERSION} as a Windows service.$\r$\n$\r$\nIt's a beta: the Docker version has had far more use.$\r$\n$\r$\nIt can install InfiniDysk too, which does the streaming. You'll need a Usenet provider and an indexer.$\r$\n$\r$\nIf ${APPNAME} is already installed, it's updated and your settings are kept."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${STAGE}\LICENSE"
!insertmacro MUI_PAGE_DIRECTORY
Page custom PortPage PortPageLeave
Page custom IdyskPage IdyskPageLeave
Page custom FoldersPage FoldersPageLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Open WalkerFlix in your browser"
!define MUI_FINISHPAGE_RUN_FUNCTION OpenBrowser
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ---------------------------------------------------------------------------
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "${APPNAME} requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  SetShellVarContext all
  SetRegView 64
  StrCpy $DataDir "$APPDATA\WalkerFlix"  ; $APPDATA = C:\ProgramData under SetShellVarContext all
  StrCpy $IdyskDir "$APPDATA\WalkerFlix InfiniDysk"
  ReadRegStr $PrevInstallDir HKLM "${REGKEY}" "InstallDir"
  ; An update goes where it already is, unless /D= says otherwise. (InstallDirRegKey looks in the 32-bit registry.)
  ${If} $PrevInstallDir != ""
  ${AndIf} $INSTDIR == "$PROGRAMFILES64\WalkerFlix Server"
    StrCpy $INSTDIR $PrevInstallDir
  ${EndIf}

  ; Upgrades keep the previously chosen port unless /PORT= overrides it.
  ReadRegStr $Port HKLM "${REGKEY}" "Port"
  ${If} $Port == ""
    StrCpy $Port "${DEFAULT_PORT}"
  ${EndIf}
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/PORT=" $R1
  ${IfNot} ${Errors}
    StrCpy $Port $R1
  ${EndIf}
  Call ValidatePort
  Pop $R0
  ${If} $R0 != "ok"
    MessageBox MB_ICONSTOP "Invalid port '$Port' - use a number from 1 to 65535." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}

  ; From before it came with one, there's already an InfiniDysk somewhere else.
  ReadRegStr $IdyskPort HKLM "${REGKEY}" "InfiniDyskPort"
  ReadRegStr $Idysk HKLM "${REGKEY}" "InfiniDysk"
  ${If} $Idysk == ""
    ${If} $PrevInstallDir == ""
      StrCpy $Idysk "1"
    ${Else}
      StrCpy $Idysk "0"
    ${EndIf}
  ${EndIf}
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/INFINIDYSK=" $R1
  ${IfNot} ${Errors}
    ${If} $R1 == "no"
      StrCpy $Idysk "0"
    ${Else}
      StrCpy $Idysk "1"
    ${EndIf}
  ${EndIf}

  ReadRegStr $Movies HKLM "${REGKEY}" "Movies"
  ReadRegStr $TV HKLM "${REGKEY}" "TV"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/MOVIES=" $R1
  ${IfNot} ${Errors}
    StrCpy $Movies $R1
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/TV=" $R1
  ${IfNot} ${Errors}
    StrCpy $TV $R1
  ${EndIf}
  ReadRegStr $Backups HKLM "${REGKEY}" "Backups"
  ClearErrors
  ${GetOptions} $R0 "/BACKUPS=" $R1
  ${IfNot} ${Errors}
    StrCpy $Backups $R1
  ${EndIf}
FunctionEnd

; Normalizes $Port to a plain integer; pushes "ok" or "bad".
Function ValidatePort
  IntOp $R9 $Port + 0
  ${If} $R9 < 1
  ${OrIf} $R9 > 65535
  ${OrIf} "$R9" != "$Port"
    Push "bad"
  ${Else}
    StrCpy $Port $R9
    Push "ok"
  ${EndIf}
FunctionEnd

Function PortPage
  !insertmacro MUI_HEADER_TEXT "Network port" "Choose the port ${APPNAME} listens on."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 48u "Phones, TVs and browsers on your network connect to this port. Windows Firewall will let them in, and nobody from outside.$\r$\n$\r$\nTo use it away from home, put a reverse proxy with https in front of it."
  Pop $0
  ${NSD_CreateLabel} 0 58u 30u 12u "Port:"
  Pop $0
  ${NSD_CreateNumber} 32u 56u 50u 13u "$Port"
  Pop $PortField
  nsDialogs::Show
FunctionEnd

Function PortPageLeave
  ${NSD_GetText} $PortField $Port
  Call ValidatePort
  Pop $0
  ${If} $0 != "ok"
    MessageBox MB_ICONEXCLAMATION "Enter a port number from 1 to 65535."
    Abort
  ${EndIf}
FunctionEnd

Function IdyskPage
  !insertmacro MUI_HEADER_TEXT "InfiniDysk" "It streams from your Usenet provider, and WalkerFlix plays from it."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateRadioButton} 0 0 100% 12u "Install it on this PC"
  Pop $IdyskHere
  ${NSD_CreateLabel} 12u 14u 280u 24u "WalkerFlix is connected to it for you. You add your Usenet provider afterwards, from the Start menu."
  Pop $0
  ${NSD_CreateRadioButton} 0 46u 100% 12u "I already have one, on another computer or NAS"
  Pop $1
  ${NSD_CreateLabel} 12u 60u 280u 24u "Enter its address and key in WalkerFlix's settings."
  Pop $0
  ${If} $Idysk == "1"
    ${NSD_Check} $IdyskHere
  ${Else}
    ${NSD_Check} $1
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function IdyskPageLeave
  ${NSD_GetState} $IdyskHere $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $Idysk "1"
  ${Else}
    StrCpy $Idysk "0"
  ${EndIf}
FunctionEnd

; "Keep on server" saves here. Pushes "ok", or "bad" for a folder that isn't there or is a whole drive.
Function CheckFolder
  Exch $R8
  ${If} $R8 == ""
    StrCpy $R8 "ok"
  ${Else}
    StrLen $R9 $R8
    ${If} $R9 > 3
    ${AndIf} ${FileExists} "$R8\*.*"
      StrCpy $R8 "ok"
    ${Else}
      StrCpy $R8 "bad"
    ${EndIf}
  ${EndIf}
  Exch $R8
FunctionEnd

Function FoldersPage
  !insertmacro MUI_HEADER_TEXT "Folders (optional)" "Where to keep movies and shows, and a second copy of your backups."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 34u "Leave movies and TV empty to only stream. If you use Sonarr and Radarr, choose the folders they use. Folders have to be on this computer, and WalkerFlix is given permission to save in them."
  Pop $0
  ${NSD_CreateLabel} 0 44u 40u 12u "Movies:"
  Pop $0
  ${NSD_CreateText} 42u 42u 190u 13u "$Movies"
  Pop $MoviesField
  ${NSD_CreateButton} 238u 41u 50u 15u "Browse..."
  Pop $0
  ${NSD_OnClick} $0 BrowseMovies
  ${NSD_CreateLabel} 0 66u 40u 12u "TV shows:"
  Pop $0
  ${NSD_CreateText} 42u 64u 190u 13u "$TV"
  Pop $TVField
  ${NSD_CreateButton} 238u 63u 50u 15u "Browse..."
  Pop $0
  ${NSD_OnClick} $0 BrowseTV
  ${NSD_CreateLabel} 0 88u 40u 12u "Backups:"
  Pop $0
  ${NSD_CreateText} 42u 86u 190u 13u "$Backups"
  Pop $BackupsField
  ${NSD_CreateButton} 238u 85u 50u 15u "Browse..."
  Pop $0
  ${NSD_OnClick} $0 BrowseBackups
  ${NSD_CreateLabel} 42u 103u 246u 20u "Best on another drive. Then set a password in Settings > Admin > Backups."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function BrowseMovies
  Pop $0
  nsDialogs::SelectFolderDialog "Where movies are kept" "$Movies"
  Pop $0
  ${If} $0 != error
    ${NSD_SetText} $MoviesField $0
  ${EndIf}
FunctionEnd

Function BrowseTV
  Pop $0
  nsDialogs::SelectFolderDialog "Where TV shows are kept" "$TV"
  Pop $0
  ${If} $0 != error
    ${NSD_SetText} $TVField $0
  ${EndIf}
FunctionEnd

Function BrowseBackups
  Pop $0
  nsDialogs::SelectFolderDialog "Where a second copy of the backups goes" "$Backups"
  Pop $0
  ${If} $0 != error
    ${NSD_SetText} $BackupsField $0
  ${EndIf}
FunctionEnd

Function FoldersPageLeave
  ${NSD_GetText} $MoviesField $Movies
  ${NSD_GetText} $TVField $TV
  ${NSD_GetText} $BackupsField $Backups
  Push $Movies
  Call CheckFolder
  Pop $0
  Push $TV
  Call CheckFolder
  Pop $1
  Push $Backups
  Call CheckFolder
  Pop $2
  ${If} "$0$1$2" != "okokok"
    MessageBox MB_ICONEXCLAMATION "Choose folders that already exist, not a whole drive, or leave them empty."
    Abort
  ${EndIf}
FunctionEnd

Function OpenBrowser
  ExecShell "open" "http://localhost:$Port/"
FunctionEnd

; ---------------------------------------------------------------------------
Section "Install"
  SetShellVarContext all
  SetRegView 64

  ; Upgrade: stop the running service before its files are replaced -
  ; `stopwait`, not `stop`, which returns while node.exe still holds its
  ; files open (the CI upgrade test caught exactly that). If the
  ; previous install lived in a different folder, unregister that service too
  ; so it can be re-registered pointing at the new location below.
  ${If} $PrevInstallDir != ""
  ${AndIf} ${FileExists} "$PrevInstallDir\WalkerFlixService.exe"
    DetailPrint "Stopping the existing ${APPNAME} service..."
    nsExec::ExecToLog '"$PrevInstallDir\WalkerFlixService.exe" stopwait'
    Pop $0
    ${If} $PrevInstallDir != $INSTDIR
      nsExec::ExecToLog '"$PrevInstallDir\WalkerFlixService.exe" uninstall'
      Pop $0
    ${EndIf}
  ${EndIf}
  ${If} $PrevInstallDir != ""
  ${AndIf} ${FileExists} "$PrevInstallDir\infinidysk\${IDYSK_ID}.xml"
    DetailPrint "Stopping InfiniDysk..."
    nsExec::ExecToLog '"$PrevInstallDir\infinidysk\${IDYSK_ID}.exe" stopwait'
    Pop $0
    ${If} $PrevInstallDir != $INSTDIR
    ${OrIf} $Idysk != "1"
      nsExec::ExecToLog '"$PrevInstallDir\infinidysk\${IDYSK_ID}.exe" uninstall'
      Pop $0
    ${EndIf}
  ${EndIf}

  ; Replace program files wholesale so stale web bundles/deps never linger.
  ; Only ever removes our own subfolders, and only if this is our install.
  ${If} ${FileExists} "$INSTDIR\WalkerFlixService.exe"
    RMDir /r "$INSTDIR\app"
    RMDir /r "$INSTDIR\node"
    RMDir /r "$INSTDIR\ffmpeg"
    RMDir /r "$INSTDIR\infinidysk"
  ${EndIf}

  SetOutPath "$INSTDIR"
  ; Program Files is already safe. Anywhere else, other accounts mustn't be able to swap what SYSTEM runs.
  StrLen $1 "$PROGRAMFILES64\"
  StrCpy $0 $INSTDIR $1
  ${If} $0 != "$PROGRAMFILES64\"
    nsExec::ExecToLog 'icacls "$INSTDIR" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(OI)(CI)RX /Q'
    Pop $0
    ${If} $0 != 0
      MessageBox MB_ICONSTOP "Couldn't protect $INSTDIR (icacls exit code $0). Choose a folder in Program Files." /SD IDOK
      SetErrorLevel 5
      Abort
    ${EndIf}
  ${EndIf}
  File /r "${STAGE}\*"
  ${If} $Idysk == "1"
    Call InstallIdysk
  ${Else}
    RMDir /r "$INSTDIR\infinidysk"
  ${EndIf}

  CreateDirectory "$DataDir\logs"
  CreateDirectory "$DataDir\temp"

  ; "&" is allowed in a folder's name but not in XML.
  ${WordReplace} "$INSTDIR" "&" "&amp;" "+" $R1
  ${WordReplace} "$DataDir" "&" "&amp;" "+" $R2
  ${WordReplace} "$Movies" "&" "&amp;" "+" $R3
  ${WordReplace} "$TV" "&" "&amp;" "+" $R4
  ${WordReplace} "$Backups" "&" "&amp;" "+" $R5

  ; WinSW reads this next to WalkerFlixService.exe every time the service starts.
  FileOpen $0 "$INSTDIR\WalkerFlixService.xml" w
  ; UTF-16, so any letters in a folder's name survive.
  FileWriteUTF16LE /BOM $0 '<?xml version="1.0" encoding="UTF-16"?>$\r$\n'
  FileWriteUTF16LE $0 '<service>$\r$\n'
  FileWriteUTF16LE $0 '  <id>${SERVICE_ID}</id>$\r$\n'
  FileWriteUTF16LE $0 '  <name>${APPNAME}</name>$\r$\n'
  FileWriteUTF16LE $0 '  <description>WalkerFlix server (port $Port).</description>$\r$\n'
  FileWriteUTF16LE $0 '  <executable>$R1\node\node.exe</executable>$\r$\n'
  FileWriteUTF16LE $0 '  <arguments>"$R1\app\dist\index.js"</arguments>$\r$\n'
  FileWriteUTF16LE $0 '  <workingdirectory>$R1\app</workingdirectory>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="PORT" value="$Port"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="WALKERLAB_DATA_DIR" value="$R2"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="WALKERLAB_PUBLIC_DIR" value="$R1\app\public"/>$\r$\n'
  ; LAN clients reach this port directly, so only believe X-Forwarded-For from
  ; a proxy on this same machine (IIS, cloudflared) - see server/src/index.ts.
  FileWriteUTF16LE $0 '  <env name="WALKERLAB_TRUST_PROXY" value="loopback"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="PATH" value="$R1\ffmpeg;$SYSDIR;$WINDIR"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="TEMP" value="$R2\temp"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="TMP" value="$R2\temp"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="WALKERFLIX_UPDATE_DIR" value="$R1\update"/>$\r$\n'
  ; Without these it would look for C:\media, as in Docker.
  FileWriteUTF16LE $0 '  <env name="WALKERFLIX_MOVIES_DIR" value="$R3"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="WALKERFLIX_TV_DIR" value="$R4"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="WALKERFLIX_BACKUP_DIR" value="$R5"/>$\r$\n'
  ${If} $Idysk == "1"
    FileWriteUTF16LE $0 '  <env name="WALKERFLIX_INFINIDYSK_URL" value="http://127.0.0.1:$IdyskPort"/>$\r$\n'
    FileWriteUTF16LE $0 '  <env name="WALKERFLIX_INFINIDYSK_KEY_FILE" value="$IdyskDir\walkerflix.key"/>$\r$\n'
  ${EndIf}
  FileWriteUTF16LE $0 '  <startmode>Automatic</startmode>$\r$\n'
  FileWriteUTF16LE $0 '  <onfailure action="restart" delay="10 sec"/>$\r$\n'
  FileWriteUTF16LE $0 '  <onfailure action="restart" delay="30 sec"/>$\r$\n'
  FileWriteUTF16LE $0 '  <resetfailure>1 hour</resetfailure>$\r$\n'
  FileWriteUTF16LE $0 '  <stoptimeout>15 sec</stoptimeout>$\r$\n'
  FileWriteUTF16LE $0 '  <logpath>$R2\logs</logpath>$\r$\n'
  FileWriteUTF16LE $0 '  <log mode="roll-by-size">$\r$\n'
  FileWriteUTF16LE $0 '    <sizeThreshold>10240</sizeThreshold>$\r$\n'
  FileWriteUTF16LE $0 '    <keepFiles>5</keepFiles>$\r$\n'
  FileWriteUTF16LE $0 '  </log>$\r$\n'
  FileWriteUTF16LE $0 '</service>$\r$\n'
  FileClose $0

  ; Register the service only if it isn't already (sc query exits 1060 when missing).
  nsExec::Exec 'sc.exe query ${SERVICE_ID}'
  Pop $0
  ${If} $0 != 0
    DetailPrint "Registering the ${APPNAME} service..."
    nsExec::ExecToLog '"$INSTDIR\WalkerFlixService.exe" install'
    Pop $0
    ${If} $0 != 0
      MessageBox MB_ICONSTOP "Couldn't register the ${APPNAME} Windows service (exit code $0)." /SD IDOK
      SetErrorLevel 3
      Abort
    ${EndIf}
  ${EndIf}

  ; Its own account, with no password and no rights but the ones given here.
  nsExec::ExecToLog 'sc.exe config ${SERVICE_ID} obj= "NT SERVICE\${SERVICE_ID}"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Couldn't set the account for the ${APPNAME} service (exit code $0)." /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  ; The data folder is locked to the service, SYSTEM and Administrators before the service first runs, so the
  ; key and settings it saves are too (Windows ignores the mode 0600 the server asks for). After it's
  ; registered, as Windows won't take its SID before that. SIDs rather than names, to work in any language. On
  ; the folder only, without /T: Windows passes it down by itself, and /T would put a folder's kind of entry on
  ; each file, which nobody could then read.
  DetailPrint "Restricting $DataDir to the service and Administrators..."
  nsExec::ExecToLog 'icacls "$DataDir" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *${SERVICE_SID}:(OI)(CI)M /Q'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Couldn't restrict permissions on $DataDir (icacls exit code $0). It will hold WalkerFlix's encryption key, so nothing was started." /SD IDOK
    SetErrorLevel 5
    Abort
  ${EndIf}
  ${If} $Movies != ""
    nsExec::ExecToLog 'icacls "$Movies" /grant *${SERVICE_SID}:(OI)(CI)M /Q'
    Pop $0
  ${EndIf}
  ${If} $TV != ""
    nsExec::ExecToLog 'icacls "$TV" /grant *${SERVICE_SID}:(OI)(CI)M /Q'
    Pop $0
  ${EndIf}
  ${If} $Backups != ""
    nsExec::ExecToLog 'icacls "$Backups" /grant *${SERVICE_SID}:(OI)(CI)M /Q'
    Pop $0
  ${EndIf}

  ${If} $Idysk == "1"
    ; Made in a folder that's locked already. WalkerFlix may read it, and nothing else in there.
    nsExec::ExecToLog '"$INSTDIR\node\node.exe" "$INSTDIR\infinidysk\setup.js" key "$IdyskDir\walkerflix.key"'
    Pop $0
    ${If} $0 == 0
      nsExec::ExecToLog 'icacls "$IdyskDir\walkerflix.key" /grant *${SERVICE_SID}:R /Q'
      Pop $0
    ${EndIf}
    ${If} $0 != 0
      MessageBox MB_ICONSTOP "Couldn't make the key WalkerFlix opens InfiniDysk with ($0)." /SD IDOK
      SetErrorLevel 6
      Abort
    ${EndIf}
  ${EndIf}

  ; The updater: runs as SYSTEM, and the service may read and start it (FRFX) but not change it.
  DetailPrint "Adding the updater..."
  InitPluginsDir
  ${WordReplace} "$INSTDIR" "&" "&amp;" "+" $R1
  FileOpen $0 "$PLUGINSDIR\task.xml" w
  FileWriteUTF16LE /BOM $0 '<?xml version="1.0" encoding="UTF-16"?>$\r$\n'
  FileWriteUTF16LE $0 '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">$\r$\n'
  FileWriteUTF16LE $0 '<RegistrationInfo><Description>Updates WalkerFlix Server when asked to from Settings, Admin.</Description><SecurityDescriptor>D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;FRFX;;;${SERVICE_SID})</SecurityDescriptor></RegistrationInfo>$\r$\n'
  FileWriteUTF16LE $0 '<Triggers/><Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>$\r$\n'
  FileWriteUTF16LE $0 '<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT1H</ExecutionTimeLimit></Settings>$\r$\n'
  FileWriteUTF16LE $0 '<Actions Context="Author"><Exec><Command>$SYSDIR\WindowsPowerShell\v1.0\powershell.exe</Command><Arguments>-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$R1\update\update.ps1"</Arguments></Exec></Actions></Task>$\r$\n'
  FileClose $0
  nsExec::ExecToLog 'schtasks.exe /create /f /tn "${TASK}" /xml "$PLUGINSDIR\task.xml"'
  Pop $0
  ${If} $0 != 0
    DetailPrint "Couldn't add the updater ($0): new versions will have to be installed by hand."
  ${EndIf}

  DetailPrint "Adding Windows Firewall rule for TCP $Port (local subnet)..."
  nsExec::Exec 'netsh advfirewall firewall delete rule name="${FWRULE}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${FWRULE}" dir=in action=allow protocol=TCP localport=$Port remoteip=localsubnet profile=any'
  Pop $0

  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKLM "${REGKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "Port" "$Port"
  WriteRegStr HKLM "${REGKEY}" "Version" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "Movies" "$Movies"
  WriteRegStr HKLM "${REGKEY}" "Backups" "$Backups"
  WriteRegStr HKLM "${REGKEY}" "TV" "$TV"
  WriteRegStr HKLM "${REGKEY}" "InfiniDysk" "$Idysk"
  WriteRegStr HKLM "${REGKEY}" "InfiniDyskPort" "$IdyskPort"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayName" "${APPNAME} (beta)"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTKEY}" "Publisher" "WalkerFlix"
  WriteRegStr HKLM "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\uninstall.exe"
  WriteRegStr HKLM "${UNINSTKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKLM "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "${UNINSTKEY}" "EstimatedSize" "$0"

  CreateDirectory "$SMPROGRAMS\WalkerFlix Server"
  WriteINIStr "$SMPROGRAMS\WalkerFlix Server\Open WalkerFlix.url" "InternetShortcut" "URL" "http://localhost:$Port/"
  CreateShortcut "$SMPROGRAMS\WalkerFlix Server\Uninstall WalkerFlix Server.lnk" "$INSTDIR\uninstall.exe"

  ${If} $Idysk == "1"
    WriteINIStr "$SMPROGRAMS\WalkerFlix Server\InfiniDysk (Usenet provider).url" "InternetShortcut" "URL" "http://localhost:$IdyskPort/"
    DetailPrint "Starting InfiniDysk..."
    nsExec::ExecToLog '"$INSTDIR\infinidysk\${IDYSK_ID}.exe" start'
    Pop $0
    ${If} $0 != 0
      MessageBox MB_ICONEXCLAMATION "InfiniDysk was installed but didn't start (exit code $0). Check the logs in $IdyskDir\logs." /SD IDOK
      SetErrorLevel 4
    ${EndIf}
  ${Else}
    Delete "$SMPROGRAMS\WalkerFlix Server\InfiniDysk (Usenet provider).url"
  ${EndIf}

  DetailPrint "Starting the ${APPNAME} service..."
  nsExec::ExecToLog '"$INSTDIR\WalkerFlixService.exe" start'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "${APPNAME} was installed but the service didn't start (exit code $0). Check the logs in $DataDir\logs - another program may already be using port $Port." /SD IDOK
    SetErrorLevel 4
  ${EndIf}
SectionEnd

; Everything but its key and starting it, which come once WalkerFlix's own service is there. Uses $0 and $R1-$R2.
Function InstallIdysk
  ${If} $IdyskPort == ""
  ${OrIf} $IdyskPort == $Port
    nsExec::ExecToStack '"$INSTDIR\node\node.exe" "$INSTDIR\infinidysk\setup.js" port $Port'
    Pop $0
    Pop $IdyskPort
    ${If} $0 != 0
      MessageBox MB_ICONSTOP "Couldn't find a free port for InfiniDysk ($0)." /SD IDOK
      SetErrorLevel 6
      Abort
    ${EndIf}
  ${EndIf}
  CreateDirectory "$IdyskDir\config"
  CreateDirectory "$IdyskDir\logs"
  CreateDirectory "$IdyskDir\temp"
  ${WordReplace} "$INSTDIR" "&" "&amp;" "+" $R1
  ${WordReplace} "$IdyskDir" "&" "&amp;" "+" $R2
  FileOpen $0 "$INSTDIR\infinidysk\${IDYSK_ID}.xml" w
  FileWriteUTF16LE /BOM $0 '<?xml version="1.0" encoding="UTF-16"?>$\r$\n'
  FileWriteUTF16LE $0 '<service>$\r$\n'
  FileWriteUTF16LE $0 '  <id>${IDYSK_ID}</id>$\r$\n'
  FileWriteUTF16LE $0 '  <name>InfiniDysk for WalkerFlix</name>$\r$\n'
  FileWriteUTF16LE $0 '  <description>Streams from your Usenet provider for WalkerFlix (port $IdyskPort, this PC only).</description>$\r$\n'
  FileWriteUTF16LE $0 '  <executable>$R1\infinidysk\infinidysk.exe</executable>$\r$\n'
  FileWriteUTF16LE $0 '  <workingdirectory>$R2</workingdirectory>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="INFINIDYSK_CONFIG_DIR" value="$R2\config"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="INFINIDYSK_LISTEN" value="127.0.0.1:$IdyskPort"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="INFINIDYSK_FFPROBE" value="$R1\ffmpeg\ffprobe.exe"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="INFINIDYSK__AUTH__API_KEY_FILE" value="$R2\walkerflix.key"/>$\r$\n'
  ; Windows has no FUSE. New versions of it come with WalkerFlix's.
  FileWriteUTF16LE $0 '  <env name="INFINIDYSK__MOUNT__FUSE" value="false"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="INFINIDYSK__UPDATE__CHECK" value="false"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="PATH" value="$SYSDIR;$WINDIR"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="TEMP" value="$R2\temp"/>$\r$\n'
  FileWriteUTF16LE $0 '  <env name="TMP" value="$R2\temp"/>$\r$\n'
  FileWriteUTF16LE $0 '  <startmode>Automatic</startmode>$\r$\n'
  FileWriteUTF16LE $0 '  <onfailure action="restart" delay="10 sec"/>$\r$\n'
  FileWriteUTF16LE $0 '  <onfailure action="restart" delay="30 sec"/>$\r$\n'
  FileWriteUTF16LE $0 '  <resetfailure>1 hour</resetfailure>$\r$\n'
  FileWriteUTF16LE $0 '  <stoptimeout>20 sec</stoptimeout>$\r$\n'
  FileWriteUTF16LE $0 '  <logpath>$R2\logs</logpath>$\r$\n'
  FileWriteUTF16LE $0 '  <log mode="roll-by-size">$\r$\n'
  FileWriteUTF16LE $0 '    <sizeThreshold>10240</sizeThreshold>$\r$\n'
  FileWriteUTF16LE $0 '    <keepFiles>5</keepFiles>$\r$\n'
  FileWriteUTF16LE $0 '  </log>$\r$\n'
  FileWriteUTF16LE $0 '</service>$\r$\n'
  FileClose $0

  nsExec::Exec 'sc.exe query ${IDYSK_ID}'
  Pop $0
  ${If} $0 != 0
    DetailPrint "Registering InfiniDysk..."
    nsExec::ExecToLog '"$INSTDIR\infinidysk\${IDYSK_ID}.exe" install'
    Pop $0
    ${If} $0 != 0
      MessageBox MB_ICONSTOP "Couldn't register the InfiniDysk Windows service (exit code $0)." /SD IDOK
      SetErrorLevel 3
      Abort
    ${EndIf}
  ${EndIf}
  nsExec::ExecToLog 'sc.exe config ${IDYSK_ID} obj= "NT SERVICE\${IDYSK_ID}"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Couldn't set the account for the InfiniDysk service (exit code $0)." /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  ; Its folder will hold the Usenet provider's password. As for WalkerFlix's own, below.
  nsExec::ExecToLog 'icacls "$IdyskDir" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *${IDYSK_SID}:(OI)(CI)M /Q'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Couldn't restrict permissions on $IdyskDir (icacls exit code $0), so nothing was started." /SD IDOK
    SetErrorLevel 5
    Abort
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------------------
Function un.onInit
  SetShellVarContext all
  SetRegView 64
  StrCpy $DataDir "$APPDATA\WalkerFlix"  ; $APPDATA = C:\ProgramData under SetShellVarContext all
  StrCpy $IdyskDir "$APPDATA\WalkerFlix InfiniDysk"
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  SetRegView 64

  DetailPrint "Stopping and removing the ${APPNAME} service..."
  nsExec::ExecToLog '"$INSTDIR\WalkerFlixService.exe" stopwait'
  Pop $0
  nsExec::ExecToLog '"$INSTDIR\WalkerFlixService.exe" uninstall'
  Pop $0
  ${If} ${FileExists} "$INSTDIR\infinidysk\${IDYSK_ID}.xml"
    nsExec::ExecToLog '"$INSTDIR\infinidysk\${IDYSK_ID}.exe" stopwait'
    Pop $0
    nsExec::ExecToLog '"$INSTDIR\infinidysk\${IDYSK_ID}.exe" uninstall'
    Pop $0
  ${EndIf}
  nsExec::Exec 'netsh advfirewall firewall delete rule name="${FWRULE}"'
  Pop $0
  nsExec::Exec 'schtasks.exe /delete /f /tn "${TASK}"'
  Pop $0
  ReadRegStr $Movies HKLM "${REGKEY}" "Movies"
  ReadRegStr $TV HKLM "${REGKEY}" "TV"
  ReadRegStr $Backups HKLM "${REGKEY}" "Backups"
  ${If} $Backups != ""
    nsExec::Exec 'icacls "$Backups" /remove:g *${SERVICE_SID} /Q'
    Pop $0
  ${EndIf}
  ${If} $Movies != ""
    nsExec::Exec 'icacls "$Movies" /remove:g *${SERVICE_SID} /Q'
    Pop $0
  ${EndIf}
  ${If} $TV != ""
    nsExec::Exec 'icacls "$TV" /remove:g *${SERVICE_SID} /Q'
    Pop $0
  ${EndIf}
  Sleep 1000

  ; Explicit paths only - never RMDir /r $INSTDIR itself, in case someone
  ; installed into a folder that also holds other things.
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\ffmpeg"
  RMDir /r "$INSTDIR\infinidysk"
  RMDir /r "$INSTDIR\update"
  Delete "$INSTDIR\WalkerFlixService.exe"
  Delete "$INSTDIR\WalkerFlixService.xml"
  Delete "$INSTDIR\WalkerFlixService.*.log"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  RMDir /r "$SMPROGRAMS\WalkerFlix Server"
  DeleteRegKey HKLM "${UNINSTKEY}"
  DeleteRegKey HKLM "${REGKEY}"

  ${un.GetParameters} $R0
  ClearErrors
  ${un.GetOptions} $R0 "/PURGE" $R1
  ${IfNot} ${Errors}
    RMDir /r "$DataDir"
    RMDir /r "$IdyskDir"
  ${Else}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete the data in $DataDir and $IdyskDir?$\r$\n$\r$\nThis permanently deletes every account, list, setting and backup in there, and your Usenet provider's details, and can't be undone. Choose No to keep it for a future reinstall." /SD IDNO IDNO keepData
      RMDir /r "$DataDir"
      RMDir /r "$IdyskDir"
    keepData:
  ${EndIf}
SectionEnd
