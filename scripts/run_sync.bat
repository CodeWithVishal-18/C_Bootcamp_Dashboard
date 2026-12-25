@echo off
setlocal
cd /d "%~dp0\.."

if not exist "logs" mkdir "logs"

echo ================================================== >> "logs\sync.log"
echo [%date% %time%] Starting scheduled CodeChef sync >> "logs\sync.log"

where python >nul 2>&1
if errorlevel 1 (
    echo [%date% %time%] ERROR: python not found in PATH >> "logs\sync.log"
    exit /b 1
)

python "scripts\sync.py" --delay 2.5 --page-delay 1.2 >> "logs\sync.log" 2>&1
set EXIT_CODE=%errorlevel%

echo [%date% %time%] Finished with exit code %EXIT_CODE% >> "logs\sync.log"
exit /b %EXIT_CODE%
