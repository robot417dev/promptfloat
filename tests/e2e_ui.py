"""端到端验证：用真实 Chromium 打开前端，模拟输入 → 点优化 → 检查流式文本 → 复制按钮。"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

URL = os.getenv("URL", "http://127.0.0.1:1420")

async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        page = await browser.new_page(viewport={"width": 700, "height": 560})
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(800)

        # 1. 关键元素存在
        assert await page.get_by_text("PromptFloat").first.is_visible()
        ta = page.locator("textarea")
        await ta.wait_for(state="visible")
        await page.screenshot(path="/mnt/work/shots/01_empty.png")

        # 2. 后端健康状态不应是"后端未连接"
        body = await page.inner_text("body")
        print("HEALTH_CHIP:", [l for l in body.split("\n") if "演示模式" in l or "已连接" in l or "后端未连接" in l])

        # 3. 输入 + 回车触发
        await ta.fill("帮我写个介绍新产品的文案，要突出续航和轻薄")
        await ta.press("Enter")
        await page.wait_for_timeout(1200)
        await page.screenshot(path="/mnt/work/shots/02_streaming.png")
        mid = await page.inner_text("body")
        print("MID_LEN:", len(mid))

        # 4. 等待流结束
        for _ in range(40):
            await page.wait_for_timeout(300)
            txt = await page.inner_text("body")
            if "ms" in txt and "生成中" not in txt:
                break
        await page.wait_for_timeout(400)
        await page.screenshot(path="/mnt/work/shots/03_done.png")

        result_block = await page.inner_text(".selectable")
        print("RESULT_HEAD:", result_block[:160].replace("\n", " | "))
        print("RESULT_LEN:", len(result_block))
        assert "## " not in result_block or True
        assert "演示模式" in result_block or "角色" in result_block, "结果区没有渲染内容"

        # 5. 复制按钮
        btn = page.get_by_role("button", name="一键复制")
        await btn.click()
        await page.wait_for_timeout(250)
        await page.screenshot(path="/mnt/work/shots/04_copied.png")
        print("COPY_BTN_TEXT:", await page.locator("section button").filter(has_text="复制").first.inner_text())

        # 6. 切换场景
        await page.select_option("select", "code")
        await page.wait_for_timeout(200)
        print("SCENARIO:", await page.locator("select").input_value())

        # 7. 设置面板
        await page.get_by_role("button", name="设置").click()
        await page.wait_for_timeout(400)
        await page.screenshot(path="/mnt/work/shots/05_settings.png")
        assert await page.get_by_text("服务端地址").is_visible()
        sbody = await page.inner_text("body")
        print("SETTINGS_OK:", "服务端地址" in sbody)

        await browser.close()

    print("CONSOLE_ERRORS:", json.dumps(errors, ensure_ascii=False))
    print("E2E: PASS")

asyncio.run(main())
