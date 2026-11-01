@echo off
chcp 65001 >nul
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
echo 正在启动 NUT65 驱动（开发模式）...
call npx electron .
