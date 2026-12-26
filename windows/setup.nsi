Unicode True
Name "AI Meter"
OutFile "AIMeter-${VARIANT}.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\AI Meter"
SetCompressor /SOLID lzma
ShowInstDetails nevershow
!include "MUI2.nsh"
!include "x64.nsh"
!define MUI_ICON "common\app.ico"
!define MUI_UNICON "common\app.ico"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter"
!define MUI_WELCOMEPAGE_TITLE "安装 AI Meter ${VERSION} · ${VARIANT}"
!define MUI_WELCOMEPAGE_TEXT "AI Meter 会在首次启动时自动读取常用 AI 工具的本机用量日志。可在设置中断开数据源。跨设备同步默认关闭。$\r$\n$\r$\n更新前请先从系统托盘退出旧版 AI Meter。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AI Meter.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "AI Meter"
VIAddVersionKey "FileDescription" "AI Meter Setup (${VARIANT})"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "AI Meter contributors"
!macro RequireStopped
  checkRunning:
  System::Call 'kernel32::OpenEventW(i 0x100000, i 0, w "Local\AI-Meter-Open-v1") p.r0'
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "请从系统托盘退出 AI Meter 后重试。" /SD IDCANCEL IDRETRY checkRunning
    Abort
  ${EndIf}
!macroend

Var NativeTarget
Function .onInit
  ; This bootstrap runs as x86. Select by native OS architecture even under emulation.
  ${If} ${IsNativeARM64}
    StrCpy $NativeTarget "arm64"
  ${ElseIf} ${IsNativeAMD64}
    StrCpy $NativeTarget "x64"
  ${ElseIf} ${IsNativeIA32}
    StrCpy $NativeTarget "x86"
  ${Else}
    MessageBox MB_ICONSTOP "无法识别此系统的处理器架构。" /SD IDOK
    Abort
  ${EndIf}
  !if "${VARIANT}" != "Universal"
    !if "${VARIANT}" != "x86"
      ${If} $NativeTarget != "${VARIANT}"
        MessageBox MB_ICONSTOP "此安装包适用于 ${VARIANT}。你的系统是 $NativeTarget，请改用 Universal 通用安装包。" /SD IDOK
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
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\AI Meter.lnk" "$INSTDIR\AI Meter.exe" "" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "DisplayName" "AI Meter"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\AI Meter.lnk"
  Delete "$INSTDIR\AI Meter.exe"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\app.ico"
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
