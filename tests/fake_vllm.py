"""测试用：模拟 vLLM 的 OpenAI 兼容接口，验证真实模式的流式转发。"""
import asyncio, json
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse

app = FastAPI()

@app.get("/v1/models")
async def models():
    return {"object": "list", "data": [{"id": "Qwen2.5-1.5B-Instruct", "object": "model"}]}

@app.post("/v1/chat/completions")
async def chat(req: Request):
    body = await req.json()
    assert body.get("stream") is True
    assert body["model"] == "Qwen2.5-1.5B-Instruct"
    sysmsg = body["messages"][0]["content"]
    assert "提示词优化专家" in sysmsg or "工程师" in sysmsg or "文案" in sysmsg or "数据分析" in sysmsg

    async def gen():
        for w in ["## 角色\n", "资深测试工程师\n\n", "## 任务\n", "验证转发链路。"]:
            yield f"data: {json.dumps({'id':'x','object':'chat.completion.chunk','created':0,'model':body['model'],'choices':[{'index':0,'delta':{'content':w},'finish_reason':None}]}, ensure_ascii=False)}\n\n"
            await asyncio.sleep(0.01)
        yield "data: [DONE]\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream")
