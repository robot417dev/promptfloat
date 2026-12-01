#!/usr/bin/env bash
# ============================================================
#  PromptFloat 一键启动（macOS / Linux）
#  用法：  bash start.sh
#  端口：  默认 8765，可在 .env 里改 PORT=xxxx 覆盖
# ============================================================
set -e
cd "$(dirname "$0")"

echo
echo "============================================"
echo "  PromptFloat  后端启动器"
echo "============================================"
echo

if ! command -v python3 >/dev/null 2>&1; then
  echo "[X] 没检测到 python3。macOS 可用 brew install python 安装。"
  exit 1
fi

if [ ! -d ".venv" ]; then
  echo "[1/3] 首次运行，正在创建虚拟环境..."
  python3 -m venv .venv
fi

echo "[2/3] 检查依赖..."
# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --upgrade pip -q
python -m pip install -r requirements.txt -q

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  echo "[i] 已自动生成 .env（默认 MOCK_MODE=auto）"
fi

# ---- 读取 .env 里的 HOST / PORT（没写就用默认值）----
HOST_FROM_ENV=""
PORT_FROM_ENV=""
if [ -f ".env" ]; then
  HOST_FROM_ENV="$(grep -E '^[[:space:]]*HOST[[:space:]]*=' .env | tail -n 1 | sed -E 's/^[^=]*=[[:space:]]*//; s/[[:space:]]*$//; s/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/')" || true
  PORT_FROM_ENV="$(grep -E '^[[:space:]]*PORT[[:space:]]*=' .env | tail -n 1 | sed -E 's/^[^=]*=[[:space:]]*//; s/[[:space:]]*$//; s/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/')" || true
fi
HOST="${HOST_FROM_ENV:-127.0.0.1}"
PORT="${PORT_FROM_ENV:-8765}"
export HOST PORT

echo "[3/3] 启动服务： http://${HOST}:${PORT}"
echo "      文档页： http://${HOST}:${PORT}/docs"
echo "      按 Ctrl+C 可停止"
echo "      想换端口：编辑 server/.env 里的 PORT= 那一行"
echo

exec python -m uvicorn app:app --host "$HOST" --port "$PORT"
