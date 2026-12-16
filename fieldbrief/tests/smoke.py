"""可选浏览器端到端演练。全程使用本地样例，下载放在临时目录。"""

from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
with sync_playwright() as proc, TemporaryDirectory() as temp:
    browser = proc.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    work = Path(temp)
    page = browser.new_page(viewport={"width": 1280, "height": 850})
    page.set_default_timeout(2500)
    err = []
    page.on("pageerror", lambda e: err.append(str(e)))
    page.on("dialog", lambda d: d.accept("演练"))
    html = (root / "legacy.html").read_text(encoding="utf-8")
    html = html.replace(
        '<link rel="stylesheet" href="style.css">',
        "<style>" + (root / "style.css").read_text(encoding="utf-8") + "</style>",
    )
    for asset in ("engine.js", "ui.js", "app.js"):
        html = html.replace(
            f'<script src="{asset}"></script>',
            "<script>" + (root / asset).read_text(encoding="utf-8") + "</script>",
        )
    page.set_content(html)

    def click(name):
        page.get_by_role("button", name=name).first.click()

    def width():
        assert not err, err
        for w in [390, 1280]:
            page.set_viewport_size({"width": w, "height": 850})
            assert page.evaluate("document.documentElement.scrollWidth") <= w, (
                w,
                page.evaluate("document.documentElement.scrollWidth"),
            )

    def download(label, path):
        with page.expect_download() as event:
            click(label)
        event.value.save_as(path)

    def upload(label, path):
        with page.expect_file_chooser() as event:
            click(label)
        event.value.set_files(path)
        page.wait_for_timeout(100)

    width()
    click("筛选资料 →")
    width()

    page.get_by_label("搜索已有资料").fill("SciMaster")
    assert page.locator("article").count() == 1
    click("审核 →")
    width()
    click("开始计时")
    page.get_by_label("审核人").fill("示例审核员")
    click("确认原文支持")
    assert "公开事实" in page.inner_text("main")
    click("预览报告")
    click("生成访谈提纲")
    width()
    download("导出简报", work / "brief.md")
    download("保存进度", work / "fsave.json")
    upload("导入进度", work / "fsave.json")
    assert "公开事实" in page.inner_text("main")
    click("审核 →")
    page.get_by_label("支持结论").fill("不存在")
    assert "缺有效引文" in page.inner_text("main")
    upload("导入调研包", root / "examples/sdk-replay.json")
    assert "EAS" in page.inner_text("main")
    page.get_by_label("切换调研样例").select_option("2")
    click("筛选资料 →")
    assert "资料冲突" in page.inner_text("main")
    assert not err, err
    browser.close()
    print("浏览器演练通过")
