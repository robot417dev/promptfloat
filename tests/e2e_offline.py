"""验证前端在"后端断开"时的错误提示（而不是白屏或静默失败）。"""
import asyncio
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
        page = await b.new_page(viewport={"width": 700, "height": 560})
        # 拦掉所有 /api 请求，模拟后端全挂
        await page.route("**/api/**", lambda route: route.abort())
        await page.goto("http://127.0.0.1:1420", wait_until="domcontentloaded")
        await page.wait_for_timeout(1200)

        body = await page.inner_text("body")
        assert "后端未连接" in body, body[:300]
        print("OFFLINE_CHIP: OK")

        await page.locator("textarea").fill("测试一句话")
        await page.locator("textarea").press("Enter")
        await page.wait_for_timeout(1500)
        await page.screenshot(path="/mnt/work/shots/06_offline.png")
        body2 = await page.inner_text("body")
        assert "出错了" in body2, body2[:400]
        print("ERROR_UI: OK")
        print("SNIPPET:", [l for l in body2.split("\n") if "出错了" in l or "服务端" in l or "后端" in l][:4])
        await b.close()

asyncio.run(main())
