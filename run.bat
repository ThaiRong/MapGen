@echo off
chcp 65001 >nul
rem Запуск MapGen в режиме разработки (vite + Tauri).
rem Переиспользует scripts/tauri-dev.bat: поднимает VS-окружение,
rem задаёт CARGO_TARGET_DIR в %%TEMP%% (обход блокировки антивируса)
rem и запускает "npm run tauri dev". Закройте окно приложения — сессия завершится.
cd /d "%~dp0"
call "%~dp0scripts\tauri-dev.bat"
pause
