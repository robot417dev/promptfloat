import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Vite 配置：Tauri 官方约定 dev 端口固定 1420，且不清屏（方便看 Rust 日志）
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // 让浏览器预览模式能跨域访问本地 FastAPI 服务
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8765",
        changeOrigin: true,
      },
    },
  },
  build: {
    target: "chrome105",
    outDir: "dist",
  },
});
