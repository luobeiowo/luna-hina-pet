@echo off
chcp 65001 >nul
setlocal

set "EXE=%~dp0src-tauri\target\release\hina-luna-companion.exe"

if not exist "%EXE%" (
  echo [Hina & Luna] 未找到已编译的桌面端程序：
  echo   %EXE%
  echo.
  echo 请先在本目录执行：npm run tauri:build:nobundle
  pause
  exit /b 1
)

start "" /D "%~dp0" "%EXE%"
endlocal
