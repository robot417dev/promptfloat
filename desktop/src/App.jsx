import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOptimizeStream } from "./lib/useOptimizeStream";
import {
  closeWindow,
  copyText,
  getServerBase,
  hideWindow,
  isTauri,
  minimizeWindow,
} from "./lib/bridge";

// 场景选项：先本地兜底，若后端 /api/scenarios 返回则用后端的（后端是唯一真相）
const FALLBACK_SCENARIOS = [
  { value: "general", label: "通用" },
  { value: "code", label: "代码生成" },
  { value: "copy", label: "文案创作" },
  { value: "data", label: "数据分析" },
];

export default function App() {
  const [input, setInput] = useState("");
  const [scenario, setScenario] = useState("general");
  const [scenarios, setScenarios] = useState(FALLBACK_SCENARIOS);
  const [copied, setCopied] = useState(false);
  const [health, setHealth] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [serverBase, setServerBaseState] = useState(getServerBase());
  const inputRef = useRef(null);
  const resultRef = useRef(null);

  const { text, status, meta, error, start, stop } = useOptimizeStream();
  const streaming = status === "streaming";
  const canRun = input.trim().length > 0 && !streaming;

  // -------- 启动时：探测后端健康状态 + 拉场景列表 --------
  const loadHealth = useCallback(async () => {
    try {
      const r = await fetch(`${getServerBase()}/api/health`, { cache: "no-store" });
      setHealth(await r.json());
    } catch {
      setHealth({ status: "down" });
    }
  }, []);

  useEffect(() => {
    loadHealth();
    fetch(`${getServerBase()}/api/scenarios`)
      .then((r) => r.json())
      .then((d) => d?.items?.length && setScenarios(d.items))
      .catch(() => {});
    // 浮窗呼出时自动聚焦输入框（PRD 3.2 要求）
    setTimeout(() => inputRef.current?.focus(), 60);
  }, [loadHealth]);

  // -------- 流式输出时，结果区自动滚到底部，保证总能看到最新文字 --------
  useEffect(() => {
    const el = resultRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);

  // -------- 桌面端：托盘"设置"菜单 → 打开设置面板 --------
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten;
    (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await listen("open-settings", () => setShowSettings(true));
    })();
    return () => unlisten?.();
  }, []);

  // -------- 桌面端：失焦自动隐藏（PRD 3.1） --------
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten;
    (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      unlisten = await win.onFocusChanged(({ payload: focused }) => {
        // 设置面板打开时不隐藏，否则用户点不到输入框
        if (!focused && !showSettings) win.hide();
      });
    })();
    return () => unlisten?.();
  }, [showSettings]);

  // -------- 提交：Enter 触发，Shift+Enter 换行 --------
  const run = useCallback(async () => {
    if (!input.trim() || streaming) return;
    await start({ userInput: input.trim(), scenario });
  }, [input, scenario, start, streaming]);

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      run();
    }
    // Esc 快速收起窗口
    if (e.key === "Escape") {
      e.preventDefault();
      hideWindow();
    }
  };

  // -------- 一键复制 + 自动隐藏（PRD 3.2） --------
  const onCopy = async () => {
    if (!text) return;
    try {
      await copyText(text);
      setCopied(true);
      setTimeout(async () => {
        setCopied(false);
        await hideWindow(); // 复制后自动隐藏，让用户回原界面直接粘贴
      }, 650);
    } catch {
      setCopied(false);
    }
  };

  const statusChip = useMemo(() => {
    if (!health || health.status === "down")
      return { text: "后端未连接", tone: "bg-red-500/15 text-red-300 border-red-500/30" };
    if (health.mode === "mock")
      return { text: "演示模式", tone: "bg-amber-500/15 text-amber-300 border-amber-500/30" };
    return {
      text: `已连接 ${health.model}`,
      tone: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    };
  }, [health]);

  return (
    <div className="h-screen w-screen p-3 flex items-stretch">
      {/* 整个卡片：圆角 + 毛玻璃 + 阴影 */}
      <div className="relative flex-1 flex flex-col rounded-2xl overflow-hidden shadow-float bg-ink-900/95 backdrop-blur-xl border border-white/10">
        {/* ===== 顶部标题栏（可拖动） ===== */}
        <header className="drag-region flex items-center gap-2 px-4 h-11 shrink-0 border-b border-white/5 bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-md bg-gradient-to-br from-brand-400 to-brand-600 grid place-items-center text-[11px] font-bold text-ink-900">
              P
            </div>
            <span className="text-[13px] font-semibold text-white/90 tracking-wide">
              PromptFloat
            </span>
          </div>

          <span
            className={`no-drag ml-1 px-2 py-[2px] rounded-full border text-[10px] leading-4 ${statusChip.tone}`}
            title="点击检查后端连接"
            onClick={loadHealth}
          >
            {statusChip.text}
          </span>

          <div className="flex-1" />

          {/* 窗口按钮（no-drag，否则点不动） */}
          <div className="no-drag flex items-center gap-1">
            <IconBtn label="设置" onClick={() => setShowSettings((v) => !v)}>
              <GearIcon />
            </IconBtn>
            <IconBtn label="最小化" onClick={() => minimizeWindow()}>
              <MinusIcon />
            </IconBtn>
            <IconBtn label="隐藏（Esc）" onClick={() => hideWindow()} accent>
              <CloseIcon />
            </IconBtn>
          </div>
        </header>

        {/* ===== 场景 + 输入 ===== */}
        <section className="px-4 pt-3 shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <label className="text-[11px] text-white/40">场景</label>
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              className="bg-ink-700/80 text-white/90 text-[12px] rounded-lg px-2 py-1 outline-none border border-white/10 focus:border-brand-500/60"
            >
              {scenarios.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-white/25">Enter 优化 · Shift+Enter 换行</span>
          </div>

          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={3}
            placeholder="用一句话说出你的需求，比如：帮我写个介绍新产品的文案…"
            className="thin-scroll w-full resize-none bg-ink-800/80 text-[13px] leading-6 text-white/90 placeholder-white/25 rounded-xl px-3 py-2.5 outline-none border border-white/10 focus:border-brand-500/60 transition-colors"
          />

          <div className="flex items-center gap-2 mt-2">
            <button
              onClick={run}
              disabled={!canRun}
              className="px-3.5 py-1.5 rounded-lg text-[12px] font-medium bg-brand-600 text-white hover:bg-brand-500 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              {streaming ? "生成中…" : "优化提示词"}
            </button>
            {streaming && (
              <button
                onClick={stop}
                className="px-3 py-1.5 rounded-lg text-[12px] text-white/70 bg-white/5 hover:bg-white/10 border border-white/10"
              >
                停止
              </button>
            )}
            <div className="flex-1" />
            {meta?.elapsed_ms != null && (
              <span className="text-[10px] text-white/30">{meta.elapsed_ms} ms</span>
            )}
          </div>
        </section>

        {/* ===== 结果区 ===== */}
        <section className="flex-1 min-h-0 px-4 py-3">
          <div className="h-full flex flex-col rounded-xl bg-ink-800/60 border border-white/5">
            <div className="flex items-center gap-2 px-3 h-8 shrink-0 border-b border-white/5">
              <span className="text-[11px] text-white/40">优化结果</span>
              <div className="flex-1" />
              <button
                onClick={onCopy}
                disabled={!text}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all disabled:opacity-30 ${
                  copied
                    ? "bg-emerald-500 text-white"
                    : "bg-white/10 text-white/85 hover:bg-white/20"
                }`}
              >
                {copied ? "已复制 ✓" : "一键复制"}
              </button>
            </div>

            <div
              ref={resultRef}
              className="thin-scroll flex-1 overflow-y-auto px-3 py-2.5 text-[13px] leading-7 text-white/85 selectable"
            >
              {error ? (
                <div className="text-red-300 text-[12px] leading-6">
                  <div className="font-medium mb-1">出错了</div>
                  <div className="opacity-90">{error.message}</div>
                  {error.hint && (
                    <div className="mt-2 text-white/50 text-[11px] leading-5">{error.hint}</div>
                  )}
                </div>
              ) : text ? (
                <RichText text={text} streaming={streaming} />
              ) : (
                <div className="text-white/25 text-[12px]">
                  {streaming ? "正在思考…" : "优化后的结构化提示词会显示在这里"}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ===== 设置浮层 ===== */}
        {showSettings && (
          <div className="absolute inset-0 z-20 bg-ink-900/95 backdrop-blur px-5 py-4 flex flex-col">
            <div className="flex items-center mb-3">
              <span className="text-[13px] font-semibold text-white/90">设置</span>
              <div className="flex-1" />
              <IconBtn label="关闭设置" onClick={() => setShowSettings(false)}>
                <CloseIcon />
              </IconBtn>
            </div>

            <label className="text-[11px] text-white/45 mb-1">服务端地址</label>
            <div className="flex gap-2">
              <input
                value={serverBase}
                onChange={(e) => setServerBaseState(e.target.value)}
                placeholder="http://127.0.0.1:8765"
                className="flex-1 bg-ink-800 text-[12px] text-white/90 rounded-lg px-2.5 py-1.5 outline-none border border-white/10"
              />
              <button
                onClick={async () => {
                  const { setServerBase } = await import("./lib/bridge");
                  setServerBase(serverBase);
                  loadHealth();
                  setShowSettings(false);
                }}
                className="px-3 rounded-lg text-[12px] bg-brand-600 text-white hover:bg-brand-500"
              >
                保存
              </button>
            </div>

            <div className="mt-4 text-[11px] leading-6 text-white/45 space-y-1">
              <div>· 全局呼出快捷键：Ctrl/Cmd + Shift + P（需重新启动 App 生效）</div>
              <div>· 失焦自动隐藏：桌面端默认开启，点设置面板时暂停</div>
              <div>· 浏览器预览模式下，剪贴板与隐藏窗口会自动降级</div>
              {health && (
                <div className="pt-2 text-white/30 break-all">
                  后端：{health.vllm_base_url || "—"} · 模型：{health.model || "—"}
                </div>
              )}
            </div>

            <div className="flex-1" />
            <button
              onClick={() => closeWindow()}
              className="mt-2 py-1.5 rounded-lg text-[12px] text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25"
            >
              退出 PromptFloat
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 极简 Markdown 渲染：只处理 ## 标题 / - 列表 / 空行，避免引入大库      */
/* ------------------------------------------------------------------ */
function RichText({ text, streaming }) {
  const blocks = useMemo(() => {
    return text.split("\n").map((line, i) => {
      if (/^#{1,6}\s/.test(line)) {
        return (
          <div key={i} className="mt-3 first:mt-0 mb-1 text-[12px] font-semibold text-brand-400">
            {line.replace(/^#{1,6}\s/, "")}
          </div>
        );
      }
      if (/^\s*[-*]\s/.test(line)) {
        return (
          <div key={i} className="pl-3 relative">
            <span className="absolute left-0 text-white/35">·</span>
            {line.replace(/^\s*[-*]\s/, "")}
          </div>
        );
      }
      if (line.trim() === "") return <div key={i} className="h-1.5" />;
      // 粗体 **xxx**
      const parts = line.split(/(\*\*[^*]+\*\*)/g);
      return (
        <div key={i}>
          {parts.map((p, j) =>
            /^\*\*[^*]+\*\*$/.test(p) ? (
              <strong key={j} className="text-white font-semibold">
                {p.slice(2, -2)}
              </strong>
            ) : (
              <span key={j}>{p}</span>
            )
          )}
        </div>
      );
    });
  }, [text]);

  return (
    <div className="selectable">
      {blocks}
      {streaming && (
        <span className="inline-block w-[7px] h-[15px] translate-y-[2px] bg-brand-400 animate-caret" />
      )}
    </div>
  );
}

/* ---------------- 小图标 ---------------- */
function IconBtn({ children, onClick, label, accent }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`w-6 h-6 grid place-items-center rounded-md transition-colors ${
        accent
          ? "hover:bg-red-500/25 text-white/50 hover:text-red-200"
          : "hover:bg-white/10 text-white/45 hover:text-white/85"
      }`}
    >
      {children}
    </button>
  );
}

const svg = "w-3.5 h-3.5";
const GearIcon = () => (
  <svg className={svg} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
  </svg>
);
const MinusIcon = () => (
  <svg className={svg} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M5 12h14" />
  </svg>
);
const CloseIcon = () => (
  <svg className={svg} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);
