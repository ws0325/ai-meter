Unicode True
Name "AI Meter"
OutFile "AIMeter-x64.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\AI Meter"
SetCompressor /SOLID lzma
ShowInstDetails nevershow
!include "MUI2.nsh"
!include "x64.nsh"
!define MUI_ICON "payload\app.ico"
!define MUI_UNICON "payload\app.ico"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter"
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
VIAddVersionKey "FileDescription" "AI Meter Setup (x64)"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "AI Meter contributors"
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "需要 64 位 Windows。"
    Abort
  ${EndIf}
FunctionEnd
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "payload\*"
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
