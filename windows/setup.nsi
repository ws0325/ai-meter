Unicode True
!if "${VARIANT}" != "x64"
  !error "Only Windows x64 is supported"
!endif
Name "QuotaWink"
OutFile "ArgusAIUsage-${VARIANT}.exe"
RequestExecutionLevel user
; Keep the published folder and executable for existing installs and pinned shortcuts.
InstallDir "$LOCALAPPDATA\Programs\Argus AI Usage"
!ifdef QUICK
  SetCompressor zlib
!else
  SetCompressor /SOLID lzma
!endif
ShowInstDetails show
BrandingText "QuotaWink ${VERSION} · ${VARIANT}"
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
!include "StrFunc.nsh"
${StrStr}
!include "assets.nsh"
!define MUI_ICON "common\app.ico"
!define MUI_UNICON "common\app.ico"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter"
!define MUI_WELCOMEPAGE_TITLE "$(WelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(WelcomeBody)"
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDirectory
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Argus AI Usage.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "Japanese"
!insertmacro MUI_LANGUAGE "Korean"

LangString WelcomeTitle ${LANG_ENGLISH} "Install QuotaWink ${VERSION} · ${VARIANT}"
LangString WelcomeTitle ${LANG_SIMPCHINESE} "安装 QuotaWink ${VERSION} · ${VARIANT}"
LangString WelcomeTitle ${LANG_JAPANESE} "QuotaWink ${VERSION} · ${VARIANT} のセットアップ"
LangString WelcomeTitle ${LANG_KOREAN} "QuotaWink ${VERSION} · ${VARIANT} 설치"
LangString WelcomeBody ${LANG_ENGLISH} "Choose an installation drive and folder on the next page. Your usage data stays in your Windows profile.$\r$\n$\r$\nThe desktop app uses Microsoft WebView2. If missing, setup will install it online. First launch scans local AI usage logs. Device sync is off by default."
LangString WelcomeBody ${LANG_SIMPCHINESE} "下一步可选择盘符和安装文件夹。账本保留在当前 Windows 用户目录中，升级不会清空记录。$\r$\n$\r$\n应用使用独立窗口。若缺少 Microsoft WebView2，安装程序会联网安装。首次启动会扫描本机 AI 用量日志，跨设备同步默认关闭。"
LangString WelcomeBody ${LANG_JAPANESE} "次の画面でドライブとフォルダーを選択します。利用記録は Windows ユーザーフォルダーに保存されます。$\r$\n$\r$\nMicrosoft WebView2 がなければオンラインでインストールします。初回起動時に利用ログを読み取ります。端末同期は既定でオフです。"
LangString WelcomeBody ${LANG_KOREAN} "다음 화면에서 설치 드라이브와 폴더를 선택하세요. 기록은 Windows 사용자 폴더에 보관됩니다.$\r$\n$\r$\nMicrosoft WebView2가 없으면 온라인으로 설치합니다. 처음 실행할 때 사용량 로그를 읽습니다. 기기 동기화는 기본적으로 꺼져 있습니다."
LangString BadFolder ${LANG_ENGLISH} "Choose a writable, dedicated application folder on a local drive."
LangString BadFolder ${LANG_SIMPCHINESE} "请在本机磁盘选择可写的应用专用文件夹，例如 D:\Apps\QuotaWink。"
LangString BadFolder ${LANG_JAPANESE} "ローカルドライブ上の書き込み可能な専用フォルダーを選択してください。"
LangString BadFolder ${LANG_KOREAN} "로컬 드라이브에서 쓰기 가능한 앱 전용 폴더를 선택하세요."
LangString RuntimeError ${LANG_ENGLISH} "Microsoft WebView2 is required. Connect to the internet, install WebView2 and try again."
LangString RuntimeError ${LANG_SIMPCHINESE} "未能安装 Microsoft WebView2。请联网安装 WebView2 运行时后重试。"
LangString RuntimeError ${LANG_JAPANESE} "Microsoft WebView2 ランタイムをインストールして再試行してください。"
LangString RuntimeError ${LANG_KOREAN} "Microsoft WebView2 런타임을 설치하고 다시 시도하세요."
LangString StopFirst ${LANG_ENGLISH} "Quit the running version from the tray and try again."
LangString StopFirst ${LANG_SIMPCHINESE} "请先从系统托盘退出正在运行的版本，然后重试。"
LangString StopFirst ${LANG_JAPANESE} "タスクトレイから使用中のバージョンを終了してから、再試行してください。"
LangString StopFirst ${LANG_KOREAN} "트레이에서 실행 중인 버전을 종료한 후 다시 시도하세요."
LangString WrongCPU ${LANG_ENGLISH} "QuotaWink requires Windows on an Intel or AMD x64 processor."
LangString WrongCPU ${LANG_SIMPCHINESE} "QuotaWink 仅支持使用 Intel 或 AMD x64 处理器的 Windows 电脑。"
LangString WrongCPU ${LANG_JAPANESE} "QuotaWink は Intel または AMD の x64 プロセッサを搭載した Windows PC でのみ使用できます。"
LangString WrongCPU ${LANG_KOREAN} "QuotaWink는 Intel 또는 AMD x64 프로세서를 사용하는 Windows PC에서만 실행됩니다."

LangString InstallFailed ${LANG_ENGLISH} "The update could not finish. Reopen QuotaWink and try again. If it cannot open, run the installer again."
LangString InstallFailed ${LANG_SIMPCHINESE} "更新未完成，请重新打开 QuotaWink 后重试。若无法打开，请重新运行安装程序。"
LangString InstallFailed ${LANG_JAPANESE} "更新が完了しませんでした。QuotaWink を開いて再試行してください。開けない場合はインストーラを再実行してください。"
LangString InstallFailed ${LANG_KOREAN} "업데이트하지 못했습니다. QuotaWink를 다시 열고 시도하세요. 열리지 않으면 설치 프로그램을 다시 실행하세요."
LangString RelaunchFailed ${LANG_ENGLISH} "The update is installed. Open QuotaWink from the Start menu."
LangString RelaunchFailed ${LANG_SIMPCHINESE} "更新已安装。请从开始菜单重新打开 QuotaWink。"
LangString RelaunchFailed ${LANG_JAPANESE} "更新が完了しました。スタートメニューから QuotaWink を開いてください。"
LangString RelaunchFailed ${LANG_KOREAN} "업데이트가 설치되었습니다. 시작 메뉴에서 QuotaWink를 여세요."

LangString Recovery ${LANG_ENGLISH} "Automatic recovery failed. Your previous installation is in:$\r$\n$Previous$\r$\nRestore it to:$\r$\n$INSTDIR"
LangString Recovery ${LANG_SIMPCHINESE} "自动恢复失败。旧版本保留在以下位置，请将该文件夹恢复到原安装路径。$\r$\n旧版本：$Previous$\r$\n原路径：$INSTDIR"
LangString Recovery ${LANG_JAPANESE} "自動復元に失敗しました。旧バージョンを元の場所に戻してください。$\r$\n保存先：$Previous$\r$\n元の場所：$INSTDIR"
LangString Recovery ${LANG_KOREAN} "자동 복구에 실패했습니다. 이전 버전을 원래 위치에 복원하세요.$\r$\n이전 버전: $Previous$\r$\n원래 위치: $INSTDIR"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "QuotaWink"
VIAddVersionKey "FileDescription" "QuotaWink Setup (${VARIANT})"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 ws0325 | AGPL-3.0-only"
!macro RequireStopped
  checkRunning:
  System::Call 'kernel32::OpenEventW(i 0x100000, i 0, w "Local\AI-Meter-Open-v1") p.r0'
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(StopFirst)" /SD IDCANCEL IDRETRY checkRunning
    Abort
  ${EndIf}
!macroend

Var AutoUpdate
Var Relaunch
Var Staged
Var Previous
Var Discardable
Var GuardEvent
Var Original

Function CheckDirectory
  ${GetRoot} "$INSTDIR" $1
  ${If} $1 == ""
  ${OrIf} $1 == "$INSTDIR"
  ${OrIf} "$1\" == "$INSTDIR"
    Goto invalid
  ${EndIf}
  ${If} $Original != "$INSTDIR"
    FindFirst $0 $2 "$INSTDIR\*.*"
    checkEntry:
    StrCmp $2 "" doneEntries
    StrCmp $2 "." nextEntry
    StrCmp $2 ".." nextEntry
    FindClose $0
    Goto invalid
    nextEntry:
    FindNext $0 $2
    Goto checkEntry
    doneEntries:
    FindClose $0
  ${EndIf}
  ClearErrors
  CreateDirectory "$INSTDIR"
  GetTempFileName $0 "$INSTDIR"
  IfErrors invalid
  Delete "$0"
  Return
  invalid:
  MessageBox MB_OK|MB_ICONEXCLAMATION "$(BadFolder)" /SD IDOK
  Abort
FunctionEnd

Function EnsureWebView
  !define RUNTIME "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
  ReadRegStr $0 HKLM "${RUNTIME}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${RUNTIME}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    InitPluginsDir
    File /oname=$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe "MicrosoftEdgeWebview2Setup.exe"
    DetailPrint "Microsoft Edge WebView2 Runtime"
    ClearErrors
    ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $1
    ${If} ${Errors}
    ${OrIf} $1 != 0
      MessageBox MB_OK|MB_ICONSTOP "$(RuntimeError)" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInit
  ; Use the registered, known old directory when updating across the rename.
  ReadRegStr $0 HKCU "${KEY}" "UninstallString"
  ${If} $0 == '"$LOCALAPPDATA\Programs\AI Meter\Uninstall.exe"'
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\AI Meter"
    StrCpy $Original "$INSTDIR"
  ${EndIf}
  ReadRegStr $1 HKCU "${KEY}" "InstallLocation"
  ; 1.5.1 registered only its uninstaller. Accept the exact default path
  ; with the original product markers, never a path from a command line.
  ${If} $1 == ""
  ${AndIf} $0 == '"$LOCALAPPDATA\Programs\Argus AI Usage\Uninstall.exe"'
  ${AndIf} ${FileExists} "$LOCALAPPDATA\Programs\Argus AI Usage\Uninstall.exe"
  ${AndIf} ${FileExists} "$LOCALAPPDATA\Programs\Argus AI Usage\installer.txt"
  ${AndIf} ${FileExists} "$LOCALAPPDATA\Programs\Argus AI Usage\Argus AI Usage.exe"
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Argus AI Usage"
    StrCpy $Original "$INSTDIR"
  ${EndIf}
  ${If} $1 != ""
  ${AndIf} $0 == '"$1\Uninstall.exe"'
    ${If} ${FileExists} "$1\Argus AI Usage.exe"
      StrCpy $INSTDIR "$1"
      StrCpy $Original "$1"
    ${EndIf}
  ${EndIf}
  ; Check the native OS before replacing any installed files.
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_ICONSTOP "$(WrongCPU)" /SD IDOK
    Abort
  ${EndIf}
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/ARGUSUPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $AutoUpdate "yes"
    ClearErrors
    ${GetOptions} $0 "/ARGUSRESTART" $1
    ${IfNot} ${Errors}
      StrCpy $Relaunch "yes"
    ${EndIf}
  ${Else}
    ClearErrors
    ${GetOptions} $0 "/ARGUSMOVE" $1
    ${IfNot} ${Errors}
      StrCpy $AutoUpdate "move"
    ${EndIf}
  ${EndIf}
  ${If} $AutoUpdate != ""
    ; Only the signed, staged auto-update waits. Manual installs keep the running-app guard.
    StrCpy $1 120
    waitForTray:
    System::Call 'kernel32::OpenEventW(i 0x100000, i 0, w "Local\AI-Meter-Open-v1") p.r0'
    ${If} $0 != 0
      System::Call 'kernel32::CloseHandle(p r0)'
      IntOp $1 $1 - 1
      IntCmp $1 0 timedOut timedOut
      Sleep 250
      Goto waitForTray
      timedOut:
      ${If} $Relaunch == "yes"
        MessageBox MB_OK|MB_ICONEXCLAMATION "$(InstallFailed)"
      ${EndIf}
      Abort
    ${EndIf}
  ${EndIf}
  !insertmacro RequireStopped
FunctionEnd

Function un.onInit
  !insertmacro RequireStopped
FunctionEnd

; Refuse to follow a junction/symlink into another directory during cleanup.
!macro CheckTree DIR
  !insertmacro CheckNode "${DIR}"
  !insertmacro CheckNode "${DIR}\dist"
  !insertmacro CheckNode "${DIR}\dist\assets"
!macroend

!macro CheckNode DIR
  StrCpy $7 "${DIR}"
  System::Call 'kernel32::GetFileAttributesW(w r7) i.r8'
  ${If} $8 != -1
    IntOp $8 $8 & 0x410
    ${If} $8 != 16
      Abort
    ${EndIf}
  ${EndIf}
!macroend

; Match actual directory entries against the previous build's receipt. Older
; installers have no receipt, so accept explicit links in their HTML only.
; Never interpolate a filename read from another build into a Delete path.
!macro RemoveOldAsset EXT
  FindFirst $4 $5 "$Previous\dist\assets\*.${EXT}"
  ${DoWhile} $5 != ""
    StrLen $9 "$5"
    StrLen $8 ".${EXT}"
    IntOp $9 $9 - $8
    StrCpy $7 "$5" "" $9
    ${If} $9 < 10
    ${OrIf} $9 > 89
    ${OrIf} $7 != ".${EXT}"
      FindNext $4 $5
      ${Continue}
    ${EndIf}
    IntOp $8 $9 - 9
    StrCpy $7 "$5" 1 $8
    ${If} $7 != "-"
      FindNext $4 $5
      ${Continue}
    ${EndIf}
    ${DoWhile} $9 > 0
      IntOp $9 $9 - 1
      StrCpy $7 "$5" 1 $9
      ${StrStr} $8 "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-" "$7"
      ${If} $8 == ""
        ${ExitDo}
      ${EndIf}
    ${Loop}
    ${If} $8 != ""
      ClearErrors
      FileOpen $6 "$R5" r
      ${IfNot} ${Errors}
        ${Do}
          FileRead $6 $7
          ${If} ${Errors}
            ${ExitDo}
          ${EndIf}
          ${StrStr} $8 $7 '"/assets/$5"'
          ${If} $8 != ""
            Delete "$Previous\dist\assets\$5"
            ${ExitDo}
          ${EndIf}
        ${Loop}
        FileClose $6
      ${EndIf}
    ${EndIf}
    FindNext $4 $5
  ${Loop}
  FindClose $4
  ClearErrors
!macroend

; A directory swap must not strand unrelated files in the old temp folder.
; Rename never overwrites an existing file. Do not descend into subdirectories.
!macro PreserveExtras SUBDIR
  FindFirst $4 $5 "$Previous${SUBDIR}\*"
  ${DoWhile} $5 != ""
    ${If} $5 != "."
    ${AndIf} $5 != ".."
    ${AndIfNot} ${FileExists} "$INSTDIR${SUBDIR}\$5"
      Rename "$Previous${SUBDIR}\$5" "$INSTDIR${SUBDIR}\$5"
    ${EndIf}
    FindNext $4 $5
  ${Loop}
  FindClose $4
  RMDir "$Previous${SUBDIR}"
  ClearErrors
!macroend

!macro RemoveProgram DIR
  Delete "${DIR}\Argus AI Usage.exe"
  Delete "${DIR}\node.exe"
  Delete "${DIR}\app.ico"
  Delete "${DIR}\catalog.json"
  Delete "${DIR}\installer.txt"
  Delete "${DIR}\THIRD_PARTY.md"
  Delete "${DIR}\Node-LICENSE.txt"
  Delete "${DIR}\LICENSE.txt"
  Delete "${DIR}\dist\assets.list"
  Delete "${DIR}\dist\index.html"
  Delete "${DIR}\dist\mark.svg"
  Delete "${DIR}\dist\server.mjs"
  RMDir "${DIR}\dist\assets"
  RMDir "${DIR}\dist"
  Delete "${DIR}\Uninstall.exe"
  RMDir "${DIR}"
!macroend

; WebView2 and virus scanners can briefly hold an open file after the
; single-instance event disappears. Retry each same-volume rename, including
; rollback, with a bounded wait. Never overwrite an occupied destination.
!macro RetryRename From To
  StrCpy $R9 12
  ${Do}
    ClearErrors
    Rename "${From}" "${To}"
    ${IfNot} ${Errors}
      ${ExitDo}
    ${EndIf}
    IntOp $R9 $R9 - 1
    ${If} $R9 == 0
      SetErrors
      ${ExitDo}
    ${EndIf}
    Sleep 250
  ${Loop}
!macroend

Section
  !insertmacro RequireStopped
  ; Silent /D installs skip the interactive directory page. Only a known
  ; registered installation may be updated in a nonempty directory.
  ${If} ${Silent}
  ${AndIf} $AutoUpdate != "yes"
    Call CheckDirectory
  ${EndIf}
  !insertmacro CheckTree "$INSTDIR"
  SetShellVarContext current
  Call EnsureWebView
  StrCpy $Staged "$INSTDIR"
  ${If} $AutoUpdate == "yes"
    ; Hold the single-instance event until the swap and registry update finish.
    System::Call 'kernel32::CreateEventW(p 0, i 0, i 0, w "Local\AI-Meter-Open-v1") p.r0 ?e'
    Pop $1
    StrCpy $GuardEvent $0
    ${If} $0 == 0
    ${OrIf} $1 == 183
      Abort
    ${EndIf}
    ${If} $Original != "$INSTDIR"
      Abort
    ${EndIf}
    ReadRegStr $0 HKCU "${KEY}" "DisplayVersion"
    ReadRegStr $1 HKCU "${KEY}" "UninstallString"
    ${If} $0 == ""
    ${OrIf} $1 != '"$INSTDIR\Uninstall.exe"'
      Abort
    ${EndIf}
    ${VersionCompare} "${VERSION}" "$0" $2
    ${If} $2 != 1
      Abort
    ${EndIf}
    IfFileExists "$INSTDIR\Argus AI Usage.exe" +2
    Abort
  ${EndIf}
  ; Also stage a manual upgrade of a registered installation. This keeps
  ; the old asset receipt and HTML intact until extraction has succeeded.
  ${If} $AutoUpdate == "yes"
  ${OrIf} $Original == "$INSTDIR"
    ClearErrors
    ${GetParent} "$INSTDIR" $3
    ; GetParent of D:\QuotaWink returns D:, which is drive-relative.
    ${GetRoot} "$INSTDIR" $4
    ${If} $3 == $4
      StrCpy $3 "$3\"
    ${EndIf}
    GetTempFileName $Staged "$3"
    GetTempFileName $Previous "$3"
    IfErrors 0 +2
    Abort
    Delete "$Staged"
    Delete "$Previous"
    CreateDirectory "$Staged"
    IfErrors 0 +2
    Abort
  ${EndIf}
  ; At this point we own only a new staging directory or a checked, empty
  ; installation directory. Remember this through any extraction failure.
  StrCpy $Discardable "yes"
  ClearErrors
  SetOutPath "$Staged"
  File "x64\*"
  File /r "common\*"
  FileOpen $0 "$Staged\installer.txt" w
  FileWrite $0 "${VARIANT}"
  FileClose $0
  WriteUninstaller "$Staged\Uninstall.exe"
  ${If} ${Errors}
    Abort
  ${EndIf}
  ${If} $Staged != "$INSTDIR"
    SetOutPath "$TEMP"
    !insertmacro RetryRename "$INSTDIR" "$Previous"
    ${If} ${Errors}
      Abort
    ${EndIf}
    !insertmacro RetryRename "$Staged" "$INSTDIR"
    ${If} ${Errors}
      !insertmacro RetryRename "$Previous" "$INSTDIR"
      ${If} ${Errors}
        StrCpy $Relaunch "no"
        MessageBox MB_OK|MB_ICONSTOP "$(Recovery)"
      ${EndIf}
      Abort
    ${EndIf}
    StrCpy $Discardable ""
    !insertmacro CheckTree "$Previous"
    StrCpy $R5 "$Previous\dist\assets.list"
    ${IfNot} ${FileExists} "$R5"
      StrCpy $R5 "$Previous\dist\index.html"
    ${EndIf}
    !insertmacro RemoveOldAsset js
    !insertmacro RemoveOldAsset css
    !insertmacro RemoveOldAsset svg
    !insertmacro RemoveOldAsset woff2
    !insertmacro RemoveProgram "$Previous"
    !insertmacro PreserveExtras "\dist\assets"
    !insertmacro PreserveExtras "\dist"
    !insertmacro PreserveExtras ""
  ${Else}
    StrCpy $Discardable ""
  ${EndIf}
  ${If} $INSTDIR == "$LOCALAPPDATA\Programs\AI Meter"
    Delete "$INSTDIR\AI Meter.exe"
    Delete "$SMPROGRAMS\AI Meter.lnk"
  ${EndIf}
  Delete "$SMPROGRAMS\Argus AI Usage.lnk"
  CreateShortcut "$SMPROGRAMS\QuotaWink.lnk" "$INSTDIR\Argus AI Usage.exe" "" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayName" "QuotaWink"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Function .onInstSuccess
  ${If} $AutoUpdate == "yes"
  ${AndIf} $Relaunch == "yes"
    ; A running guard would forward activation to the departed tray process.
    System::Call 'kernel32::CloseHandle(p $GuardEvent)'
    StrCpy $GuardEvent 0
    SetOutPath "$INSTDIR"
    ClearErrors
    Exec '"$INSTDIR\Argus AI Usage.exe"'
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(RelaunchFailed)"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInstFailed
  ; Covers extraction errors, both failed swaps and rollback. Never touch the
  ; previous installation or any files that were not part of this build.
  ${If} $Discardable == "yes"
    SetOutPath "$TEMP"
    !insertmacro CheckTree "$Staged"
    !insertmacro RemoveBuildAssets "$Staged"
    !insertmacro RemoveProgram "$Staged"
  ${EndIf}
  ${If} $Relaunch == "yes"
    ${If} $GuardEvent != ""
    ${AndIf} $GuardEvent != 0
      System::Call 'kernel32::CloseHandle(p $GuardEvent)'
    ${EndIf}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(InstallFailed)"
  ${EndIf}
FunctionEnd

Section "Uninstall"
  ; The application may have opened during the confirmation page.
  !insertmacro RequireStopped
  SetShellVarContext current
  ReadRegStr $0 HKCU "${KEY}" "UninstallString"
  ReadRegStr $1 HKCU "${KEY}" "InstallLocation"
  ReadRegStr $2 HKCU "${KEY}" "DisplayVersion"
  ${un.GetRoot} "$INSTDIR" $3
  ${If} $3 == ""
  ${OrIf} $3 == "$INSTDIR"
  ${OrIf} "$3\" == "$INSTDIR"
  ${OrIf} $0 != '"$INSTDIR\Uninstall.exe"'
  ${OrIf} $1 != "$INSTDIR"
  ${OrIf} $2 != "${VERSION}"
  ${OrIfNot} ${FileExists} "$INSTDIR\Argus AI Usage.exe"
  ${OrIfNot} ${FileExists} "$INSTDIR\installer.txt"
    Abort
  ${EndIf}
  !insertmacro CheckTree "$INSTDIR"
  Delete "$SMPROGRAMS\Argus AI Usage.lnk"
  Delete "$SMPROGRAMS\QuotaWink.lnk"
  DeleteRegKey HKCU "${KEY}"
  !insertmacro RemoveBuildAssets "$INSTDIR"
  !insertmacro RemoveProgram "$INSTDIR"
SectionEnd
