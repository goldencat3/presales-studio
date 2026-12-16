"""可选的 Playwright 跨应用验证。下载与截图仅写入临时目录。"""

from playwright.sync_api import sync_playwright
from pathlib import Path
import os
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parents[1]
errors = []
with sync_playwright() as proc, TemporaryDirectory() as output:
    b = proc.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    p = b.new_page(viewport={"width": 1350, "height": 955})
    p.set_default_timeout(2500)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda e: print(e.text[:130]))
    p.set_content((root / "demo/Presales-Studio-v2.html").read_text(encoding="utf-8"))

    def a(key):
        p.locator('[data-a="' + key + '"]').first.click()
        p.wait_for_timeout(80)

    def ok():
        p.click("#pop [type=submit]")
        p.wait_for_timeout(80)

    def check(t):
        assert t in p.inner_text("body"), p.inner_text("body")[-460:]

    def dl(key, name):
        with p.expect_download() as d:
            a(key)
        d.value.save_as(Path(output) / name)

    def shot(k):
        p.evaluate('document.querySelector("#toast").textContent=""')
        p.screenshot(path=Path(output) / ("demo-" + k + ".png"))

    shot("overview")
    a("tour")
    check("用一次验收决策")
    a("close")
    a("go:claims")
    a("card:8")
    shot("doc")
    a("close")
    a("go:report")
    dl("book", "售后知识库-选型对照.xlsx")
    dl("handout", "fieldbrief-handoff.json")
    a("connect")
    check("2 条已确认")
    shot("transfer")
    ok()
    check("搜索结果测试")
    a("rankExample:0:1")
    check("未通过")
    shot("risk")
    ok()
    a("rankExample:0:2")
    check("100.0%")
    ok()
    check("Q07")
    shot("compare")
    a("go:home")
    check("1 项必须条件未满足")
    a("go:req")
    check("待澄清")
    a("go:report")
    dl("book", "售后知识库-PoC执行.xlsx")
    a("other")
    a("go:report")
    a("connect")
    check("已有对应项目")
    print("跨项目通过")
    a("projects")
    a("select:0")
    a("go:lab")
    a("sample:0:2")
    ok()
    check("2131")
    a("go:report")
    dl("book", "门户压测-执行记录.xlsx")
    assert not errors, errors
    b.close()
    print("整合演示和导出检查完成")
