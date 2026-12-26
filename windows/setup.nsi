Unicode True
Name "Argus AI Usage"
OutFile "ArgusAIUsage-${VARIANT}.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Argus AI Usage"
!ifdef QUICK
  SetCompressor zlib
!else
  SetCompressor /SOLID lzma
!endif
ShowInstDetails show
BrandingText "Argus AI Usage ${VERSION} · ${VARIANT}"
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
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

LangString WelcomeTitle ${LANG_ENGLISH} "Install Argus AI Usage ${VERSION} · ${VARIANT}"
LangString WelcomeTitle ${LANG_SIMPCHINESE} "安装 Argus AI Usage ${VERSION} · ${VARIANT}"
LangString WelcomeTitle ${LANG_JAPANESE} "Argus AI Usage ${VERSION} · ${VARIANT} のセットアップ"
LangString WelcomeTitle ${LANG_KOREAN} "Argus AI Usage ${VERSION} · ${VARIANT} 설치"
LangString WelcomeBody ${LANG_ENGLISH} "Choose an installation drive and folder on the next page. Your usage data stays in your Windows profile.$\r$\n$\r$\nThe desktop app uses Microsoft WebView2. If missing, setup will install it online. First launch scans local AI usage logs. Device sync is off by default."
LangString WelcomeBody ${LANG_SIMPCHINESE} "下一步可选择盘符和安装文件夹。账本保留在当前 Windows 用户目录中，升级不会清空记录。$\r$\n$\r$\n应用使用独立窗口。若缺少 Microsoft WebView2，安装程序会联网安装。首次启动会扫描本机 AI 用量日志，跨设备同步默认关闭。"
LangString WelcomeBody ${LANG_JAPANESE} "次の画面でドライブとフォルダーを選択します。利用記録は Windows ユーザーフォルダーに保存されます。$\r$\n$\r$\nMicrosoft WebView2 がなければオンラインでインストールします。初回起動時に利用ログを読み取ります。端末同期は既定でオフです。"
LangString WelcomeBody ${LANG_KOREAN} "다음 화면에서 설치 드라이브와 폴더를 선택하세요. 기록은 Windows 사용자 폴더에 보관됩니다.$\r$\n$\r$\nMicrosoft WebView2가 없으면 온라인으로 설치합니다. 처음 실행할 때 사용량 로그를 읽습니다. 기기 동기화는 기본적으로 꺼져 있습니다."
LangString BadFolder ${LANG_ENGLISH} "Choose a writable, dedicated application folder on a local drive."
LangString BadFolder ${LANG_SIMPCHINESE} "请在本机磁盘选择可写的应用专用文件夹，例如 D:\Apps\Argus AI Usage。"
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
LangString UnknownCPU ${LANG_ENGLISH} "This processor could not be identified."
LangString UnknownCPU ${LANG_SIMPCHINESE} "无法识别此系统的处理器架构。"
LangString UnknownCPU ${LANG_JAPANESE} "プロセッサの種類を特定できません。"
LangString UnknownCPU ${LANG_KOREAN} "프로세서 유형을 확인할 수 없습니다."
LangString WrongCPU ${LANG_ENGLISH} "This package is for ${VARIANT}. Use the Universal installer on this PC."
LangString WrongCPU ${LANG_SIMPCHINESE} "此安装包适用于 ${VARIANT}。请改用 Universal 通用安装包。"
LangString WrongCPU ${LANG_JAPANESE} "このパッケージは ${VARIANT} 用です。Universal 版をご使用ください。"
LangString WrongCPU ${LANG_KOREAN} "이 파일은 ${VARIANT}용입니다. Universal 설치 파일을 이용하세요."

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Argus AI Usage"
VIAddVersionKey "FileDescription" "Argus AI Usage Setup (${VARIANT})"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Argus AI Usage contributors"
!macro RequireStopped
  checkRunning:
  System::Call 'kernel32::OpenEventW(i 0x100000, i 0, w "Local\AI-Meter-Open-v1") p.r0'
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(StopFirst)" /SD IDCANCEL IDRETRY checkRunning
    Abort
  ${EndIf}
!macroend

Var NativeTarget
Var AutoUpdate
Var Relaunch
Var Staged
Var Previous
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
  ${EndIf}
  ReadRegStr $1 HKCU "${KEY}" "InstallLocation"
  ${If} $1 != ""
  ${AndIf} $0 == '"$1\Uninstall.exe"'
    IfFileExists "$1\Argus AI Usage.exe" 0 +2
    StrCpy $INSTDIR "$1"
  ${EndIf}
  StrCpy $Original "$INSTDIR"
  ; This bootstrap runs as x86. Select by native OS architecture even under emulation.
  ${If} ${IsNativeARM64}
    StrCpy $NativeTarget "arm64"
  ${ElseIf} ${IsNativeAMD64}
    StrCpy $NativeTarget "x64"
  ${ElseIf} ${IsNativeIA32}
    StrCpy $NativeTarget "x86"
  ${Else}
    MessageBox MB_ICONSTOP "$(UnknownCPU)" /SD IDOK
    Abort
  ${EndIf}
  !if "${VARIANT}" != "Universal"
    !if "${VARIANT}" != "x86"
      ${If} $NativeTarget != "${VARIANT}"
        MessageBox MB_ICONSTOP "$(WrongCPU)" /SD IDOK
        Abort
      ${EndIf}
    !endif
  !endif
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
      Abort
    ${EndIf}
  ${EndIf}
  !insertmacro RequireStopped
FunctionEnd

Function un.onInit
  !insertmacro RequireStopped
FunctionEnd

!macro RemoveProgram DIR
  Delete "${DIR}\Argus AI Usage.exe"
  Delete "${DIR}\node.exe"
  Delete "${DIR}\app.ico"
  Delete "${DIR}\catalog.json"
  Delete "${DIR}\installer.txt"
  Delete "${DIR}\THIRD_PARTY.md"
  Delete "${DIR}\Node-LICENSE.txt"
  Delete "${DIR}\LICENSE.txt"
  Delete "${DIR}\dist\assets\*.js"
  Delete "${DIR}\dist\assets\*.css"
  Delete "${DIR}\dist\assets\*.svg"
  Delete "${DIR}\dist\index.html"
  Delete "${DIR}\dist\mark.svg"
  Delete "${DIR}\dist\server.mjs"
  RMDir "${DIR}\dist\assets"
  RMDir "${DIR}\dist"
  Delete "${DIR}\Uninstall.exe"
  RMDir "${DIR}"
!macroend

Section
  !insertmacro RequireStopped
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
    ClearErrors
    ${GetParent} "$INSTDIR" $3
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
  ClearErrors
  SetOutPath "$Staged"
  !if "${VARIANT}" == "Universal"
    ${If} $NativeTarget == "x64"
      File "x64\*"
    ${ElseIf} $NativeTarget == "arm64"
      File "arm64\*"
    ${Else}
      File "x86\*"
    ${EndIf}
  !else
    File "${VARIANT}\*"
  !endif
  File /r "common\*"
  FileOpen $0 "$Staged\installer.txt" w
  FileWrite $0 "${VARIANT}"
  FileClose $0
  WriteUninstaller "$Staged\Uninstall.exe"
  ${If} ${Errors}
    Abort
  ${EndIf}
  ${If} $AutoUpdate == "yes"
    SetOutPath "$TEMP"
    ClearErrors
    Rename "$INSTDIR" "$Previous"
    IfErrors 0 +2
    Abort
    Rename "$Staged" "$INSTDIR"
    ${If} ${Errors}
      Rename "$Previous" "$INSTDIR"
      Abort
    ${EndIf}
    ; Delete only the known application files, never an arbitrary directory tree.
    !insertmacro RemoveProgram "$Previous"
  ${EndIf}
  ${If} $INSTDIR == "$LOCALAPPDATA\Programs\AI Meter"
    Delete "$INSTDIR\AI Meter.exe"
    Delete "$SMPROGRAMS\AI Meter.lnk"
  ${EndIf}
  CreateShortcut "$SMPROGRAMS\Argus AI Usage.lnk" "$INSTDIR\Argus AI Usage.exe" "" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Argus AI Usage"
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
    Exec '"$INSTDIR\Argus AI Usage.exe"'
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  ReadRegStr $0 HKCU "${KEY}" "UninstallString"
  ${If} $0 == '"$INSTDIR\Uninstall.exe"'
    Delete "$SMPROGRAMS\Argus AI Usage.lnk"
    DeleteRegKey HKCU "${KEY}"
  ${EndIf}
  !insertmacro RemoveProgram "$INSTDIR"
SectionEnd
