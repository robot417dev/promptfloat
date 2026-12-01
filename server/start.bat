@echo off
REM ============================================================
REM  PromptFloat 一键启动（Windows）
REM  双击本文件即可：自动建虚拟环境 -> 装依赖 -> 启动后端
REM  端口：默认 8765，可在 .env 里改 PORT=xxxx 覆盖
REM ============================================================
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo ============================================
echo   PromptFloat  后端启动器
echo ============================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [X] 没检测到 python。请先安装 Python 3.10+：
    echo     https://www.python.org/downloads/
    echo     安装时务必勾选 "Add python.exe to PATH"
    pause
    exit /b 1
)

if not exist ".venv" (
    echo [1/3] 首次运行，正在创建虚拟环境...
    python -m venv .venv
    if errorlevel 1 (
        echo [X] 创建虚拟环境失败。
        pause
        exit /b 1
    )
)

echo [2/3] 检查依赖...
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip -q
python -m pip install -r requirements.txt -q
if errorlevel 1 (
    echo [X] 依赖安装失败，请检查网络。
    pause
    exit /b 1
)

if not exist ".env" (
    if exist ".env.example" copy ".env.example" ".env" >nul
    echo [i] 已自动生成 .env（默认 MOCK_MODE=auto）
)

REM ---- 读取 .env 里的 HOST / PORT（没写就用默认值）----
set "PF_HOST=127.0.0.1"
set "PF_PORT=8765"
if exist ".env" (
    for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do (
        if /i "%%A"=="HOST" set "PF_HOST=%%B"
        if /i "%%A"=="PORT" set "PF_PORT=%%B"
    )
)
REM 清掉可能带上的空格与引号
set "PF_HOST=%PF_HOST: =%"
set "PF_PORT=%PF_PORT: =%"
set "PF_HOST=%PF_HOST:"=%"
set "PF_PORT=%PF_PORT:"=%"
set "HOST=%PF_HOST%"
set "PORT=%PF_PORT%"

echo [3/3] 启动服务： http://%PF_HOST%:%PF_PORT%
echo       文档页： http://%PF_HOST%:%PF_PORT%/docs
echo       按 Ctrl+C 可停止
echo       想换端口：编辑 server\.env 里的 PORT= 那一行
echo.
python -m uvicorn app:app --host %PF_HOST% --port %PF_PORT%

pause
