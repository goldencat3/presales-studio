@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -B launch.py
) else if exist "venv\Scripts\python.exe" (
  "venv\Scripts\python.exe" -B launch.py
) else (
  where py >nul 2>&1
  if errorlevel 1 (
    python -B launch.py
  ) else (
    py -3 -B launch.py
  )
)
if errorlevel 1 (
  echo 请确认已安装 Python 3.12 或更高版本，并查看上方提示。
  pause
  exit /b 1
)
