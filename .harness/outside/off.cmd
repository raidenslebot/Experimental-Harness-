@echo off
rem Double-click: ends every mind at once and keeps them off. Pass the keeper folder, or keep this file inside it.
setlocal
set "K=%~dp0"
if not "%~1"=="" set "K=%~1"
if "%K:~-1%"=="\" set "K=%K:~0,-1%"
if not defined KEEPER set "KEEPER=%K%\keeper.mjs"
node "%KEEPER%" off "%K%"
pause
