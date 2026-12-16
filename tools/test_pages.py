"""在临时回环站点检查两条直接链接、前端导出和静态演示的数据边界。"""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

SITE = Path(__file__).resolve().parents[1] / "_site"


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def run(browser, base, tmp):
    page = browser.new_page(viewport={"width": 1400, "height": 950})
    errors, requests = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda r: requests.append((r.method, r.url)))
    page.set_default_timeout(8000)
    page.goto(base)
    demo = page.get_by_role("region", name="在线演示说明")
    expect(demo).to_contain_text("请使用模拟资料")
    expect(page.locator("main h1")).to_have_text("售后知识库选型")
    page.locator('[data-a="model:open"]').first.click()
    expect(page.locator("#pop")).to_contain_text("无法填写密钥")
    assert page.locator('input[type="password"]').count() == 0
    page.locator('#pop [data-a="close"]').first.click()
    demo.get_by_role("button", name="体验 PoC 验证").click()
    expect(page.locator("main h1")).to_have_text("伙伴资料门户迁移")
    page.goto(base + "?product=poc")
    expect(page.locator("main h1")).to_have_text("伙伴资料门户迁移")
    page.locator('[data-a="go:report"]').first.click()
    page.locator('[data-a="report:scope"]').click()
    page.locator('[data-a="report:none"]').click()
    page.check('#pop [name="req1"]')
    page.click("#pop [type=submit]")
    expect(page.locator(".poc-doc")).to_contain_text("所选需求已验证可行")
    for act, ext in [("briefing","pptx"), ("report:pdf","pdf")]:
        with page.expect_download(timeout=20000) as result:
            page.locator(f'[data-a="{act}"]').click()
        path = tmp / ("report." + ext)
        result.value.save_as(path)
        if ext == "pdf":
            assert path.read_bytes().startswith(b"%PDF-")
        else:
            with ZipFile(path) as z:
                assert z.testzip() is None and "ppt/presentation.xml" in z.namelist()
    page.set_viewport_size({"width":390, "height":844})
    for mode in ["体验售前选型", "体验 PoC 验证"]:
        demo.get_by_role("button", name=mode).click()
        expect(demo.get_by_role("button", name=mode)).to_have_count(0)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    assert all(method == "GET" and url in (base, base+"?product=poc", base+"favicon.ico")
               for method, url in requests), requests
    page.close()


if __name__ == "__main__":
    assert [x.name for x in SITE.iterdir()] == ["index.html"]
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(SITE))) as svc:
        worker = threading.Thread(target=svc.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as pw, TemporaryDirectory() as tmp:
                browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
                try:
                    run(browser, f"http://127.0.0.1:{svc.server_port}/", Path(tmp))
                finally:
                    browser.close()
        finally:
            svc.shutdown()
            worker.join()
    print("静态演示的双入口、移动布局、单项报告、无后端调用检查通过。")
