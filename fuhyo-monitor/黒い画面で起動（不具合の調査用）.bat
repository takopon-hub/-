@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%~dp0runtime\node.exe" set "NODE=%~dp0runtime\node.exe"
"%NODE%" --version >nul 2>&1
if errorlevel 1 goto nonode
echo 風評モニターを起動します。この画面を閉じると終了します。
start "" cmd /c "timeout /t 3 >nul & start http://localhost:8787/"
"%NODE%" server.js
pause
exit /b 0

:nonode
echo.
echo  Node.js が見つかりません。
echo  ZIPファイルを右クリックして「すべて展開」を選び、
echo  展開してできたフォルダの中で、もう一度このファイルを実行してください。
echo.
pause
exit /b 1
