"""后端单元测试：健康检查、场景列表、SSE 事件序列、错误路径。用 TestClient，无需启动端口。"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))
os.environ["MOCK_MODE"] = "on"

from fastapi.testclient import TestClient
import app as srv

client = TestClient(srv.app)


def parse_sse(raw: str):
    """把 SSE 原始文本解析成事件列表"""
    out = []
    for block in raw.split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data:"):
                out.append(json.loads(line[5:].strip()))
    return out


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    d = r.json()
    assert d["status"] == "ok"
    assert d["mode"] == "mock"
    print("  health:", d["mode"], d["model"])


def test_scenarios():
    d = client.get("/api/scenarios").json()
    vals = [i["value"] for i in d["items"]]
    assert vals == ["general", "code", "copy", "data"], vals
    assert d["default"] == "general"
    print("  scenarios:", vals)


def test_stream_mock():
    r = client.post("/api/optimize", json={"user_input": "写个回文判断函数", "scenario_type": "code"})
    assert r.status_code == 200
    evts = parse_sse(r.text)
    assert evts[0]["type"] == "start", evts[0]
    assert evts[0]["mode"] == "mock"
    deltas = [e for e in evts if e["type"] == "delta"]
    assert len(deltas) > 5, len(deltas)
    assert evts[-1]["type"] == "done", evts[-1]
    full = "".join(e["text"] for e in deltas)
    assert "回文判断函数" in full
    assert "## 角色" in full
    print(f"  deltas={len(deltas)} chars={len(full)} elapsed={evts[-1]['elapsed_ms']}ms")


def test_unknown_scenario_falls_back():
    r = client.post("/api/optimize", json={"user_input": "测试", "scenario_type": "NOT_EXIST"})
    evts = parse_sse(r.text)
    assert evts[0]["scenario"] == "general"
    print("  unknown scenario -> general OK")


def test_empty_input_rejected():
    r = client.post("/api/optimize", json={"user_input": "", "scenario_type": "general"})
    assert r.status_code == 422, r.status_code
    print("  empty input -> 422 OK")


def test_error_path_when_vllm_down():
    """MOCK_MODE=off 且 vLLM 连不上时，必须优雅地吐一条 error 事件，而不是 500 崩掉。"""
    from openai import AsyncOpenAI
    srv.MOCK_MODE = "off"
    # 指向一个肯定没人在听的端口，确保真的连不上
    dead = AsyncOpenAI(base_url="http://127.0.0.1:59999/v1", api_key="EMPTY",
                       timeout=3, max_retries=0)
    original = srv.client
    srv.client = dead
    try:
        r = client.post("/api/optimize", json={"user_input": "hi", "scenario_type": "general"})
        assert r.status_code == 200
        evts = parse_sse(r.text)
        assert evts[0]["type"] == "start"
        assert evts[0]["mode"] == "vllm"
        assert evts[-1]["type"] == "error", evts[-1]
        assert "hint" in evts[-1]
        print("  vllm down -> error event OK:", evts[-1]["message"][:50])
    finally:
        srv.MOCK_MODE = "on"
        srv.client = original


def test_prompts_all_scenarios():
    from prompts import SCENARIOS, build_messages
    for k in SCENARIOS:
        msgs = build_messages("x", k)
        assert msgs[0]["role"] == "system"
        assert len(msgs[0]["content"]) > 200
        assert msgs[1]["role"] == "user"
    print("  all 4 scenarios build messages OK")


if __name__ == "__main__":
    for fn in [test_health, test_scenarios, test_stream_mock, test_unknown_scenario_falls_back,
               test_empty_input_rejected, test_error_path_when_vllm_down, test_prompts_all_scenarios]:
        print(f"[{fn.__name__}]")
        fn()
    print("\nALL BACKEND TESTS PASSED")
