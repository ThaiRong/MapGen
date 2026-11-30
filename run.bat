@echo off
rem === MapGen launcher (dev mode): vite + Tauri window ===
rem Free port 5173 from orphaned vite processes, then start dev session.
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173" ^| findstr "LISTENING"') do taskkill /F /PID %%a >nul 2>&1
cd /d "%~dp0"
call "%~dp0scripts\tauri-dev.bat"
pause
