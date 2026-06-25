; Custom install/uninstall macros for the DevHub NSIS installer.
;
;  - customInstall    : writes the "Edit in DevHub" Windows Explorer context-menu verb.
;  - customUnInstall  : removes that verb, and — only if the user opts in on the
;                       uninstall page below — deletes everything DevHub wrote to
;                       disk (database, settings, downloaded AI models, caches) plus
;                       its launch-on-login autostart entry.
;
; The "delete my data" checkbox defaults to OFF so a normal uninstall keeps your
; data (reinstalling restores everything), and so silent uninstalls during app
; updates never wipe anything.

; electron-builder injects this file before MUI2.nsh is included, so we can only
; rely on the standalone NSIS stdlib headers here (not MUI_* macros). Include the
; ones our custom uninstall page needs explicitly — all are include-guarded.
!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh

; Uninstaller-only state. Guarded so this code is compiled solely in the
; uninstaller pass — otherwise the un.* page functions below would count as
; "uninstaller code" in the main-installer pass and trip NSIS warning 6020
; (which electron-builder treats as a fatal error).
!ifdef BUILD_UNINSTALLER
Var DevHubDeleteDataCheckbox
Var DevHubDeleteData            ; "1" when the user chose to also wipe app data
!endif

!macro customInstall
  ; "Edit in DevHub" verb — all file types
  WriteRegStr HKCU "Software\Classes\*\shell\DevHub"          ""      "Edit in DevHub"
  WriteRegStr HKCU "Software\Classes\*\shell\DevHub"          "Icon"  '"$INSTDIR\DevHub.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\DevHub\command"  ""      '"$INSTDIR\DevHub.exe" "%1"'

  ; "Edit in DevHub" verb — folders
  WriteRegStr HKCU "Software\Classes\Directory\shell\DevHub"          ""      "Edit in DevHub"
  WriteRegStr HKCU "Software\Classes\Directory\shell\DevHub"          "Icon"  '"$INSTDIR\DevHub.exe",0'
  WriteRegStr HKCU "Software\Classes\Directory\shell\DevHub\command"  ""      '"$INSTDIR\DevHub.exe" "%1"'
!macroend

; ── Uninstaller "remove my data?" page ───────────────────────────────────────
; customUnWelcomePage replaces the default welcome page, so we re-add the
; standard welcome page and then append our own opt-in page in front of the
; file-removal step.
!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.DevHubDataPageCreate un.DevHubDataPageLeave
!macroend

; Safe default — preserve data unless the box is ticked. Runs in every uninstall,
; including silent ones (updates), where the page below is never shown.
!macro customUnInit
  StrCpy $DevHubDeleteData "0"
!macroend

!ifdef BUILD_UNINSTALLER
Function un.DevHubDataPageCreate
  ; (No MUI_HEADER_TEXT here — MUI2 isn't included yet at this point in the
  ; generated script. The label below carries the full explanation instead.)
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 40u "By default your DevHub data is kept, so a future reinstall restores everything. Tick the box below to permanently delete your database, settings, downloaded AI models and caches. This cannot be undone."
  Pop $1

  ${NSD_CreateCheckbox} 0 48u 100% 12u "Delete my DevHub data (database, settings, models and caches)"
  Pop $DevHubDeleteDataCheckbox

  nsDialogs::Show
FunctionEnd

Function un.DevHubDataPageLeave
  ${NSD_GetState} $DevHubDeleteDataCheckbox $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $DevHubDeleteData "1"
  ${Else}
    StrCpy $DevHubDeleteData "0"
  ${EndIf}
FunctionEnd
!endif

!macro customUnInstall
  ; App integration that points at the now-removed exe — always clean it up.
  DeleteRegKey HKCU "Software\Classes\*\shell\DevHub"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\DevHub"

  ; Opt-in: wipe everything DevHub stored on disk.
  ${If} $DevHubDeleteData == "1"
    ; userData (devhub.db, devhub-settings.json, models, Chromium caches, tutorial)
    RMDir /r "$APPDATA\${APP_FILENAME}"
    !ifdef APP_PACKAGE_NAME
      ; Chromium also keys some cache off the package.json name.
      RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
    !endif

    ; Launch-on-login autostart entry (Electron app.setLoginItemSettings). The
    ; value name is the app name; delete the likely candidates (no-op if absent).
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_FILENAME}"
    !ifdef APP_PACKAGE_NAME
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_PACKAGE_NAME}"
    !endif
  ${EndIf}
!macroend
