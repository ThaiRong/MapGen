@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x64 >nul
set CARGO_TARGET_DIR=D:\mapgen-target
set PATH=C:\Program Files\nodejs;C:\Users\WinBug\.cargo\bin;%PATH%
cd /d "D:\MapGen"
npm run tauri dev
