#!/usr/bin/env bash
# ============================================================
#  PromptFloat 桌面端开发模式（macOS / Linux）
#  用法： bash run-desktop.sh
# ============================================================
set -e
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  echo "[1/2] 首次运行，正在安装前端依赖（约 1~2 分钟）..."
  npm install
fi

echo "[2/2] 启动桌面浮窗（首次编译 Rust 需要 3~10 分钟，请耐心等待）..."
npm run app:dev
