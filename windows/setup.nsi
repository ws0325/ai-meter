Unicode True
Name "Argus AI Usage"
OutFile "ArgusAIUsage-${VARIANT}.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Argus AI Usage"
SetCompressor /SOLID lzma
ShowInstDetails nevershow
!include "MUI2.nsh"
!include "x64.nsh"
!define MUI_ICON "common\app.ico"
!define MUI_UNICON "common\app.ico"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter"
!define MUI_WELCOMEPAGE_TITLE "$(WelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(WelcomeBody)"
!insertmacro MUI_PAGE_WELCOME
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
LangString WelcomeBody ${LANG_ENGLISH} "Argus AI Usage will read local usage logs from supported AI tools on first launch. Manage sources in Settings. Device sync is off by default.$\r$\n$\r$\nQuit the previous version from the tray before updating."
LangString WelcomeBody ${LANG_SIMPCHINESE} "Argus AI Usage 会在首次启动时读取支持的 AI 工具的本机用量日志。可在设置中断开数据源。跨设备同步默认关闭。$\r$\n$\r$\n更新前请先从系统托盘退出旧版。"
LangString WelcomeBody ${LANG_JAPANESE} "初回起動時に対応する AI ツールのローカル使用記録を読み取ります。データソースは設定から解除できます。デバイス間同期は初期状態でオフです。$\r$\n$\r$\n更新前にタスクトレイから旧バージョンを終了してください。"
LangString WelcomeBody ${LANG_KOREAN} "처음 실행할 때 지원하는 AI 도구의 로컬 사용 기록을 읽습니다. 설정에서 데이터 소스를 해제할 수 있습니다. 기기 동기화는 기본적으로 꺼져 있습니다.$\r$\n$\r$\n업데이트 전에 트레이에서 이전 버전을 종료하세요."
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
Function .onInit
  ; Use the registered, known old directory when updating across the rename.
  ReadRegStr $0 HKCU "${KEY}" "UninstallString"
  ${If} $0 == '"$LOCALAPPDATA\Programs\AI Meter\Uninstall.exe"'
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\AI Meter"
  ${EndIf}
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
  !insertmacro RequireStopped
FunctionEnd

Function un.onInit
  !insertmacro RequireStopped
FunctionEnd

Section
  !insertmacro RequireStopped
  SetShellVarContext current
  SetOutPath "$INSTDIR"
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
  ${If} $INSTDIR == "$LOCALAPPDATA\Programs\AI Meter"
    Delete "$INSTDIR\AI Meter.exe"
    Delete "$SMPROGRAMS\AI Meter.lnk"
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Argus AI Usage.lnk" "$INSTDIR\Argus AI Usage.exe" "" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Argus AI Usage"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Argus AI Usage.lnk"
  Delete "$INSTDIR\Argus AI Usage.exe"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\catalog.json"
  Delete "$INSTDIR\THIRD_PARTY.md"
  Delete "$INSTDIR\Node-LICENSE.txt"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\dist\assets\*.js"
  Delete "$INSTDIR\dist\assets\*.css"
  Delete "$INSTDIR\dist\assets\*.svg"
  Delete "$INSTDIR\dist\index.html"
  Delete "$INSTDIR\dist\mark.svg"
  Delete "$INSTDIR\dist\server.mjs"
  RMDir "$INSTDIR\dist\assets"
  RMDir "$INSTDIR\dist"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
