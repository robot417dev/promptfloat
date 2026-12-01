/**
 * bridge.js —— 唯一需要"关心运行环境"的地方
 *
 * 为什么需要这一层？
 *   同一份 React 代码，可能跑在两个地方：
 *     A. Tauri 桌面窗口里 —— 可以用 Rust 侧的原生能力（剪贴板、隐藏窗口、置顶）
 *     B. 普通浏览器里（npm run dev 后直接开 localhost:1420）—— 没有这些能力
 *   把差异集中在这一个文件，业务组件就永远只写一套。
 *
 * 每个函数都保证"在浏览器里也不会崩"，只是能力降级。
 */

// Tauri v2 会在 window 上注入 __TAURI_INTERNALS__
export const isTauri = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** 复制文本：桌面端走原生剪贴板，浏览器走 navigator.clipboard */
export async function copyText(text) {
  if (isTauri()) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
    return true;
  }
  // 浏览器降级方案（HTTP 下的 localhost 也允许）
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  // 最老式兜底：临时 textarea + execCommand
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  return ok;
}

/** 隐藏窗口（桌面端）。浏览器里没有窗口可隐藏，就什么也不做。 */
export async function hideWindow() {
  if (!isTauri()) return false;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().hide();
  return true;
}

/** 最小化窗口 */
export async function minimizeWindow() {
  if (!isTauri()) return false;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().minimize();
  return true;
}

/**
 * 退出整个应用
 *
 * 为什么不直接调用 window.close()？
 *   因为桌面端把"点 × "改成了"隐藏到托盘"（这样快捷键还能再呼出来），
 *   真正退出必须让 Rust 那边执行 exit。
 *   所以这里发一个 pf:quit 事件给 Rust，由 lib.rs 里的监听器收尾。
 */
export async function closeWindow() {
  if (!isTauri()) return false;
  const { emit } = await import("@tauri-apps/api/event");
  await emit("pf:quit");
  return true;
}

// ---------------------------------------------------------------------------
// 服务端地址：桌面端需要写死完整地址；浏览器预览走 Vite 代理，用相对路径
// ---------------------------------------------------------------------------
const STORAGE_KEY = "pf.serverBase";

export function getServerBase() {
  if (!isTauri()) return ""; // 交给 vite 的 /api 代理
  return localStorage.getItem(STORAGE_KEY) || "http://127.0.0.1:8765";
}

export function setServerBase(url) {
  localStorage.setItem(STORAGE_KEY, url.replace(/\/+$/, ""));
}
