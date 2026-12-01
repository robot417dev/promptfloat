"""
PromptFloat 服务端（FastAPI）

一句话职责：
    收到前端的一句话需求 → 套上场景模板 → 调本地 vLLM → 一个字一个字地流式吐回去。

三个端点：
    GET  /api/health      健康检查（前端用它显示"已连接模型 / 演示模式"）
    GET  /api/scenarios   场景下拉框的选项
    POST /api/optimize    SSE 流式优化（核心）

启动方式：
    uvicorn app:app --host 127.0.0.1 --port 8765
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from typing import AsyncIterator

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from openai import AsyncOpenAI
from pydantic import BaseModel, Field

from prompts import DEFAULT_SCENARIO, SCENARIOS, build_messages, scenario_labels

load_dotenv()

# ---------------------------------------------------------------------------
# 1. 配置：全部走环境变量，改配置不用改代码（.env 文件见 .env.example）
# ---------------------------------------------------------------------------
VLLM_BASE_URL = os.getenv("VLLM_BASE_URL", "http://127.0.0.1:8000/v1")
VLLM_API_KEY = os.getenv("VLLM_API_KEY", "EMPTY")          # vLLM 默认不校验，填 EMPTY 即可
VLLM_MODEL = os.getenv("VLLM_MODEL", "Qwen2.5-1.5B-Instruct")
MAX_TOKENS = int(os.getenv("MAX_TOKENS", "1024"))
TEMPERATURE = float(os.getenv("TEMPERATURE", "0.7"))
REQUEST_TIMEOUT = float(os.getenv("REQUEST_TIMEOUT", "60"))

# MOCK_MODE 三种取值：
#   on   —— 永远用本地的"演示模式"（不连 vLLM，没显卡也能先看效果）
#   off  —— 永远连真 vLLM（连不上就报错，便于排查）
#   auto —— 先探测 vLLM，连得上就用真的，连不上自动降级为演示模式（默认）
MOCK_MODE = os.getenv("MOCK_MODE", "auto").lower()

app = FastAPI(title="PromptFloat Server", version="0.1.0")

# 本地浮窗是 Tauri 的 webview，Origin 不是 http 域名，所以这里全放开。
# 只监听 127.0.0.1，对外网不可见，安全上没问题。
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

client = AsyncOpenAI(
    base_url=VLLM_BASE_URL,
    api_key=VLLM_API_KEY,
    timeout=REQUEST_TIMEOUT,
    max_retries=0,
)

# 探测结果缓存，避免每次请求都多打一次 vLLM（10 秒内复用）
_probe_cache: dict[str, object] = {"at": 0.0, "ok": False}


async def vllm_alive() -> bool:
    """探测 vLLM 是否活着：GET /v1/models，1.5 秒超时。"""
    now = time.time()
    if now - float(_probe_cache["at"]) < 10:
        return bool(_probe_cache["ok"])
    ok = False
    try:
        async with httpx.AsyncClient(timeout=1.5) as hc:
            r = await hc.get(f"{VLLM_BASE_URL.rstrip('/')}/models",
                             headers={"Authorization": f"Bearer {VLLM_API_KEY}"})
            ok = r.status_code == 200
    except Exception:
        ok = False
    _probe_cache.update({"at": now, "ok": ok})
    return ok


async def use_mock() -> bool:
    if MOCK_MODE == "on":
        return True
    if MOCK_MODE == "off":
        return False
    return not await vllm_alive()


# ---------------------------------------------------------------------------
# 2. 请求体
# ---------------------------------------------------------------------------
class OptimizeRequest(BaseModel):
    user_input: str = Field(..., min_length=1, description="用户输入的一句话需求")
    scenario_type: str = Field(DEFAULT_SCENARIO, description="场景 key：general/code/copy/data")


# ---------------------------------------------------------------------------
# 3. SSE 工具：把一个事件对象打包成 "data: {...}\n\n"
#    前端收到 type 字段就知道该干什么：start 开新气泡 / delta 追加文字 / done 收尾
# ---------------------------------------------------------------------------
def sse(obj: dict) -> str:
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n"


# ---------------------------------------------------------------------------
# 4. 演示模式：不依赖显卡，用模板"假装"流式生成，方便零基础先跑起来看效果
# ---------------------------------------------------------------------------
def _mock_text(user_input: str, scenario: str) -> str:
    """演示模式下，用各场景自己的结构骨架 + 用户原话拼出一份"像样"的结果。"""
    role = MOCK_ROLES.get(scenario, MOCK_ROLES["general"])
    return f"""## 角色
{role}

## 任务
{user_input}

## 具体要求
- 围绕上面这句需求展开，逐条写清必须做到的点
- 明确范围与边界：写多长、覆盖哪些方面、哪些不做
- 补充必要的背景约束（受众、平台、语气、数据口径）

## 输出格式
用 Markdown 小标题 + 短列表组织，可直接粘贴给另一个大模型执行。

## 背景信息
无（用户未提供额外背景；如需更准的结果，可在输入里补充受众与场景）

---
⚠️ 当前是「演示模式」：以上由本地模板生成，**没有经过真实模型推理**。
   想要真实效果，请按教程第 4 步启动 vLLM，然后把 server/.env 里的 MOCK_MODE 改成 off。
"""


MOCK_ROLES = {
    "general": "你是提示词优化专家，擅长把口语化需求重写成结构清晰、可直接执行的提示词。",
    "code": "你是资深软件工程师，擅长把模糊的开发需求改写成带验收标准的编码提示词。",
    "copy": "你是资深品牌文案策划，擅长把模糊的写作想法改写成可直接产出内容的提示词。",
    "data": "你是数据分析顾问，擅长把含糊的分析诉求改写成可执行、可验证的分析提示词。",
}


async def mock_stream(user_input: str, scenario: str) -> AsyncIterator[str]:
    text = _mock_text(user_input, scenario)
    # 每 2~4 个字吐一次，模拟打字机效果
    i = 0
    while i < len(text):
        step = 3
        yield text[i:i + step]
        i += step
        await asyncio.sleep(0.012)


# ---------------------------------------------------------------------------
# 5. 真实模式：调 vLLM 的 OpenAI 兼容接口，逐块转发
# ---------------------------------------------------------------------------
async def real_stream(messages: list[dict]) -> AsyncIterator[str]:
    stream = await client.chat.completions.create(
        model=VLLM_MODEL,
        messages=messages,
        max_tokens=MAX_TOKENS,
        temperature=TEMPERATURE,
        stream=True,
    )
    async for chunk in stream:
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta.content
        if delta:
            yield delta


# ---------------------------------------------------------------------------
# 6. 核心接口
# ---------------------------------------------------------------------------
@app.post("/api/optimize")
async def optimize(req: OptimizeRequest):
    user_input = req.user_input.strip()
    scenario = req.scenario_type if req.scenario_type in SCENARIOS else DEFAULT_SCENARIO
    messages = build_messages(user_input, scenario)

    async def event_generator() -> AsyncIterator[str]:
        started = time.time()
        mock = await use_mock()
        yield sse({
            "type": "start",
            "mode": "mock" if mock else "vllm",
            "model": VLLM_MODEL if not mock else "template-demo",
            "scenario": scenario,
        })
        try:
            if mock:
                source = mock_stream(user_input, scenario)
            else:
                source = real_stream(messages)
            async for piece in source:
                yield sse({"type": "delta", "text": piece})
            yield sse({
                "type": "done",
                "elapsed_ms": int((time.time() - started) * 1000),
            })
        except Exception as exc:                      # 网络断、模型崩、显存爆都会到这儿
            yield sse({
                "type": "error",
                "message": f"调用模型失败：{type(exc).__name__}: {exc}",
                "hint": "请检查 vLLM 是否已启动、VLLM_MODEL 名称是否一致；或把 .env 里的 MOCK_MODE 设为 on 先用演示模式。",
            })

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",   # 关掉代理缓冲，保证首字立刻到达
            "Connection": "keep-alive",
        },
    )


@app.get("/api/health")
async def health():
    alive = await vllm_alive()
    if MOCK_MODE == "on":
        mode = "mock"
    elif MOCK_MODE == "off":
        mode = "vllm"
    else:
        mode = "vllm" if alive else "mock"
    return {
        "status": "ok",
        "mode": mode,
        "vllm_reachable": alive,
        "vllm_base_url": VLLM_BASE_URL,
        "model": VLLM_MODEL,
        "max_tokens": MAX_TOKENS,
        "temperature": TEMPERATURE,
    }


@app.get("/api/scenarios")
async def scenarios():
    return {"items": scenario_labels(), "default": DEFAULT_SCENARIO}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app:app",
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8765")),
        reload=False,
    )
