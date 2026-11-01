@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在同步 via.toqmk.com 的最新界面到本地 web\ ...
node tools\update-web.js
echo.
echo 完成后重新运行 start-dev.bat 或重新打包即可。
pause
