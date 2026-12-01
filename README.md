# PromptFloat

> AI 提示词优化浮窗 —— 按 `Ctrl/Cmd + Shift + P` 随时呼出，打一句人话，秒变结构化专业提示词，一键复制回到原工作流。

基于 PRD v2.0 实现。**第一次用请先读 [`零基础实操手册.md`](./零基础实操手册.md)**，那里有不会编程也能照做的分步指南。

---

## 30 秒跑起来（网页版，看效果）

```bash
# 终端 1：后端
cd server
bash start.sh          # Windows 双击 start.bat

# 终端 2：前端
cd desktop
npm install
npm run dev            # 然后打开 http://localhost:1420
```

第一次运行默认是**演示模式**（不需要显卡），界面和流程完全真实，内容由本地模板生成。

## 接真模型

1. 装 vLLM 并启动（`server/` 里）：
   ```bash
   pip install vllm
   vllm serve ./models/qwen1.5b \
     --served-model-name Qwen2.5-1.5B-Instruct \
     --max-model-len 4096 \
     --gpu-memory-utilization 0.2 \
     --port 8000
   ```
2. 把 `server/.env` 的 `MOCK_MODE` 改成 `off`
3. 重启后端 → 界面左上角标签变绿

## 做成桌面浮窗

```bash
cd desktop
npm run app:dev        # 开发模式（Windows 双击 run-desktop.bat）
npm run app:build      # 打包安装包
```

---

## 目录结构

```
server/                  FastAPI 后端
  app.py                 /api/optimize（SSE）、/api/health、/api/scenarios
  prompts.py             4 套场景 System Prompt 模板
  .env.example           配置模板
desktop/                 Tauri + React 客户端
  src/App.jsx            全部界面
  src/lib/useOptimizeStream.js   SSE 流式接收 Hook
  src/lib/bridge.js      桌面/浏览器能力适配
  src-tauri/src/lib.rs   全局快捷键 + 托盘 + 失焦隐藏
  src-tauri/tauri.conf.json     无边框/透明/置顶窗口配置
tests/
  fake_vllm.py           模拟 vLLM，用于验证流式转发
  e2e_ui.py              Playwright 端到端界面测试
```

## 已验证

- ✅ 后端：健康检查、场景列表、SSE 流式（演示模式 & 真实模式，用假 vLLM 验证过转发链路）
- ✅ 前端：Chromium 真实浏览器端到端测试通过（输入→Enter→流式渲染→复制"已复制 ✓"→切场景→设置面板），控制台零报错
- ✅ 前端生产构建通过
- ⚠️ Tauri 桌面外壳的 Rust 代码未在本环境编译（沙箱无 Rust 工具链），需在你的电脑上首次 `npm run app:dev` 编译验证

## 环境要求

| 组件 | 版本 |
|---|---|
| Python | 3.10+ |
| Node.js | 18+ |
| Rust | 1.77+（仅桌面版需要） |
| 显卡 | NVIDIA 4GB+（仅真实模型推理需要） |

---

## 作者

**robot417dev** · GitHub [@robot417dev](https://github.com/robot417dev)

## 许可

[MIT](./LICENSE) © 2026 robot417dev —— 可自由使用、修改、商用，保留版权声明即可。
