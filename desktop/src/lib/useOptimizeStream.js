/**
 * useOptimizeStream —— 调用 /api/optimize 的 SSE Hook
 *
 * 为什么不用浏览器原生的 EventSource？
 *   EventSource 只能发 GET 请求，也不能带 JSON 请求体。
 *   而我们的接口是 POST + JSON，所以改用 fetch + ReadableStream 手动逐行解析 SSE。
 *   这段解析逻辑是整份前端代码里最"硬核"的地方，但逻辑其实很朴素：
 *     网络数据像水流一样一段段过来 → 攒进缓冲区 → 按空行切开 → 每块取 "data:" 后面的 JSON。
 */
import { useCallback, useRef, useState } from "react";
import { getServerBase } from "./bridge";

export function useOptimizeStream() {
  const [text, setText] = useState("");        // 已收到的文本（打字机效果就是这个不断变长）
  const [status, setStatus] = useState("idle"); // idle | streaming | done | error
  const [meta, setMeta] = useState(null);       // start 事件的附加信息（模式、模型、耗时）
  const [error, setError] = useState(null);
  const abortRef = useRef(null);                // 用于中途取消

  /** 中断当前生成 */
  const stop = useCallback(() => {
    abortRef.current?.abort();
    setStatus("done");
  }, []);

  /** 开始生成；返回 Promise，流结束时 resolve 完整文本 */
  const start = useCallback(async ({ userInput, scenario }) => {
    // 重置状态
    setText("");
    setError(null);
    setMeta(null);
    setStatus("streaming");

    const controller = new AbortController();
    abortRef.current = controller;

    let full = "";

    try {
      const res = await fetch(`${getServerBase()}/api/optimize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_input: userInput,
          scenario_type: scenario,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`服务端返回 ${res.status}，请确认后端已启动`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      // 循环读取，直到流结束
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // SSE 用空行分隔事件；兼容 \n\n 与 \r\n\r\n
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? ""; // 最后一段可能不完整，留到下一轮

        for (const part of parts) {
          // 一个事件块里可能有多行 data:，按规范要拼接
          const dataLines = part
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart());
          if (!dataLines.length) continue;

          const payload = dataLines.join("\n");
          if (payload === "[DONE]") continue;

          let evt;
          try {
            evt = JSON.parse(payload);
          } catch {
            continue; // 半包或心跳，忽略
          }

          if (evt.type === "start") {
            setMeta(evt);
          } else if (evt.type === "delta") {
            full += evt.text;
            setText(full);
          } else if (evt.type === "done") {
            setMeta((m) => ({ ...(m || {}), elapsed_ms: evt.elapsed_ms }));
            setStatus("done");
          } else if (evt.type === "error") {
            setError({ message: evt.message, hint: evt.hint });
            setStatus("error");
          }
        }
      }

      // 流正常结束但没收到 done 事件（极少数情况）
      setStatus((s) => (s === "streaming" ? "done" : s));
      return full;
    } catch (e) {
      if (e.name === "AbortError") return full; // 用户主动停止，不算错误
      setError({ message: String(e.message || e) });
      setStatus("error");
      return full;
    } finally {
      abortRef.current = null;
    }
  }, []);

  return { text, status, meta, error, start, stop };
}
