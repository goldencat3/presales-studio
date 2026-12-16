"""从本地访谈原文到可执行 PoC，检查内部追问和未确认记录不会混入回填表。"""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run(page, out):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    page.goto((ROOT / "demo/Presales-Studio-v2.html").as_uri())

    def act(key):
        page.locator(f'[data-a="{key}"]').first.click()

    def field(key):
        return page.locator(f'#pop [name="{key}"]')

    def submit():
        page.locator('#pop [type="submit"]').click()
        expect(page.locator("#pop")).to_be_hidden()

    def save(key, name):
        with page.expect_download() as event:
            act(key)
        event.value.save_as(out / name)
        return load_workbook(out / name, read_only=True)

    act("go:meet")
    act("interview:open")
    field("meetingName").fill("演练 · 第二次需求确认会")
    field("meetingText").fill(
        "实施后，客服新人必须独立查到故障码对应的解决方法。\n需要安排培训，让新人能独立完成操作。"
    )
    act("interview:local")
    field("method0").fill("固定 10 个场景，由客服新人独立检索，逐题对照维修手册并保留结果。")
    field("standard0").fill("10 个场景至少 9 个正确，逐题保留证据。")
    field("followup0").fill("培训是否需要交付团队到场？")
    submit()
    act("question:5")
    field("by").fill("演练 · 客服主管确认会议纪要")
    field("state").select_option("已确认")
    submit()
    book = save("acceptance", "验收表.xlsx")
    try:
        assert book.sheetnames == ["需求验收表"]
        rows = list(book.active.values)
        assert len(rows) == 8 and "已确认" in rows[-2] and "需追问" in rows[-1]
    finally:
        book.close()
    act("go:report")
    act("connect")
    expect(page.locator("#pop")).to_contain_text("固定 10 个场景")
    submit()
    act("go:execute")
    expect(page.locator("main")).to_contain_text("固定 10 个场景")
    book = save("executionBook", "检索计划.xlsx")
    try:
        assert "固定 10 个场景" in book["R06-功能"]["B4"].value
        assert "R07-功能" not in book
        assert "交付团队到场" not in str(list(book["执行计划"].values))
    finally:
        book.close()
    act("go:report")
    expect(page.locator(".poc-doc")).to_contain_text("7 项")
    assert not errors, errors


if __name__ == "__main__":
    with TemporaryDirectory() as output, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        run(browser.new_page(viewport={"width": 1400, "height": 955}), Path(output))
        browser.close()
    print("访谈整理、客户确认、需求表导出、逐项交接、PoC 执行表与报告通过")
