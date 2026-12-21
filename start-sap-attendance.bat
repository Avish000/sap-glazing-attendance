@echo off
title SAP GLAZING
cd /d "C:\Users\avish\.gemini\antigravity\scratch\sap-attendance-v2"

if not exist "node_modules" (
    echo Installing dependencies...
    call npm.cmd ci
    if errorlevel 1 (
        echo Failed to install dependencies.
        pause
        exit /b 1
    )
)

if not exist ".next\BUILD_ID" (
    echo Building SAP Attendance...
    call npm.cmd run build
    if errorlevel 1 (
        echo Build failed.
        pause
        exit /b 1
    )
)

rem If server is already running on port 3001, just open it in browser
node -e "fetch('http://localhost:3001/login').then(()=>process.exit(0)).catch(()=>process.exit(1))" >nul 2>&1
if %errorlevel%==0 (
    start "" "http://localhost:3001"
    exit /b 0
)

echo ========================================
echo            SAP GLAZING
echo ========================================
echo Running cleanly at http://localhost:3001
echo Keep this window open while using the app.
echo Press Ctrl+C to stop.
echo.

start /b "" node scripts/open-browser.mjs
call npx.cmd next start -p 3001
pause
