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
    click("整理需求与检索证据")
    width()

    download("导出检索包", work / "request.json")
    import subprocess

    subprocess.run(
        [
            sys.executable,
            root / "rag_draft.py",
            work / "request.json",
            "--out",
            work / "advice.json",
        ],
        check=True,
    )
    upload("导入模型建议", work / "advice.json")
    assert "本地脚本回放" in page.inner_text("main")
    click("去人工核验")
    width()
    assert page.locator("#sign").is_disabled()
    for i in range(3):
        page.get_by_label("实测结果").nth(i).fill(
            [
                "演练 · 成员下载成功，跨项目请求被拒绝。",
                "演练 · 检索耗时 4 秒，超出 3 秒上限。",
                "演练 · 已回滚到测试版本。",
            ][i]
        )
        page.get_by_label("人工判断").nth(i).select_option(
            label="未通过" if i == 1 else "通过"
        )
    page.get_by_label("审核人").fill("示例审核员")
    click("确认审核并生成报告")
    width()
    assert "存在未通过项" in page.inner_text("main")
    download("导出 Markdown", work / "report.md")
    download("保存进度", work / "pocsave.json")
    upload("导入进度", work / "pocsave.json")
    assert "等待签核" in page.inner_text("main")
    page.get_by_label("切换场景").select_option("2")
    click("整理需求与检索证据")
    assert "疑似冲突 · 待裁决" in page.inner_text("main")
    click("去人工核验")
    assert page.locator("#sign").is_disabled()
    assert not err, err
    browser.close()
    print("浏览器演练通过")
