@echo off
REM ============================================================
REM  PromptFloat 桌面端开发模式（Windows）
REM  前提：已装 Node.js 18+、Rust，并已 npm install
REM ============================================================
chcp 65001 >nul
cd /d "%~dp0"

if not exist "node_modules" (
    echo [1/2] 首次运行，正在安装前端依赖（约 1~2 分钟）...
    call npm install
    if errorlevel 1 (
        echo [X] npm install 失败，请检查 Node.js 是否安装、网络是否正常。
        pause
        exit /b 1
    )
)

echo [2/2] 启动桌面浮窗（首次编译 Rust 需要 3~10 分钟，请耐心等待）...
call npm run app:dev
pause
