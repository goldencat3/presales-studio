"""离线整合页回归：客户改口、选择性接收、旧轮次导出与过期交接单。"""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright


def main():
    demo = Path(__file__).resolve().parents[1] / "demo/Presales-Studio-v2.html"
    with sync_playwright() as proc, TemporaryDirectory() as output:
        browser = proc.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 1350, "height": 955})
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_content(demo.read_text(encoding="utf-8"))
        dialog = page.locator("#pop")

        def action(key):
            page.locator(f'[data-a="{key}"]').first.click()

        def submit():
            dialog.locator("[type=submit]").click()
            expect(dialog).to_be_hidden()

        def download(key, name):
            path = Path(output) / name
            with page.expect_download() as event:
                action(key)
            event.value.save_as(path)
            return path

        def downstream(qid):
            return page.evaluate("qid => proj().rows.find(r => r.qid === qid)", qid)

        # 先留下真实导出的第一版交接单，供最后一步模拟误传旧文件。
        action("go:report")
        original = download("handout", "original.json")
        action("connect")
        expect(dialog).to_contain_text("2 条已确认")
        submit()
        action("rankExample:0:2")
        expect(dialog).to_contain_text("100.0%")
        submit()
        first = downstream("Q01")
        other = downstream("Q05")
        assert first["ver"] == 1 and len(first["runs"]) == 1
        assert first["runs"][0]["status"] == "通过"
        assert other["priority"] == "必须"

        # 仅修改条件和优先级，不重新填写客户确认记录。
        action("other")
        action("go:meet")
        action("question:0")
        standard = dialog.locator("[name=standard]")
        old = standard.input_value()
        assert "90%" in old
        new = old.replace("90%", "98%")
        standard.fill(new)
        submit()
        expect(page.locator('tr[data-a="question:0"]')).to_contain_text("需追问")
        action("question:4")
        dialog.locator("[name=priority]").select_option(label="建议")
        submit()

        action("go:report")
        action("connect")
        expect(dialog).to_contain_text("核对访谈变更")
        for text in ("Q01", "90%", "98%", "Q05", "必须", "建议"):
            expect(dialog).to_contain_text(text)
        expect(dialog.locator("[name=accept0]")).to_be_checked()
        expect(dialog.locator("[name=accept1]")).not_to_be_checked()
        expect(dialog.locator("#impact")).to_contain_text("必须项缺口 1 → 2")
        expect(dialog.locator("mark")).to_have_text(["90%", "98%"])
        page.set_viewport_size({"width": 390, "height": 844})
        body = dialog.locator(".formbody")
        assert body.evaluate("(e) => e.scrollWidth <= e.clientWidth")
        dialog.locator("[name=accept1]").check()
        expect(dialog.locator("#impact")).to_contain_text("必须项缺口 1 → 1")
        dialog.locator("[name=accept1]").uncheck()
        page.set_viewport_size({"width": 1350, "height": 955})
        submit()

        expect(page.locator('tr[data-a="detail:0"]')).to_contain_text("待澄清")
        expect(page.locator('tr[data-a="detail:4"]')).to_contain_text("必须")
        current = downstream("Q01")
        assert current["ver"] == 2 and current["standard"] == new
        assert not current["confirmed"] and current["runs"] == first["runs"]
        assert downstream("Q05") == other, "未勾选的 Q05 不应被覆盖"

        action("go:report")
        markdown = download("md", "report.md").read_text(encoding="utf-8")
        assert "旧版" in markdown and "98%" in markdown and "待澄清" in markdown
        book = load_workbook(download("book", "report.xlsx"), read_only=True)
        try:
            runs = list(book["测试明细"].iter_rows(min_row=2, values_only=True))
            assert len(runs) == 1 and runs[0][0] == first["key"], runs
            assert "通过" in runs[0] and any("旧版" in str(v) for v in runs[0]), runs
        finally:
            book.close()

        # 用独立 JSON 入口重传原单，确认旧文件与直接同步遵循相同的版本判断。
        action("go:home")
        with page.expect_file_chooser() as event:
            action("handoff")
        event.value.set_files(original)
        expect(page.locator("body")).to_contain_text("旧版交接", use_inner_text=True)
        expect(page.locator("#pop[open] [name=accept0]:enabled")).to_have_count(0)
        assert downstream("Q01") == current, "旧版交接单覆盖了已接收的新版"
        action("close")

        # 填写新确认记录，旧门槛仍是 90%，书面要求为 98%，不能直接保存为已确认。
        action("go:req")
        action("edit:0")
        dialog.locator("[name=confirmed]").fill("模拟客户确认 · 复核纪要 02")
        dialog.locator("[type=submit]").click()
        expect(dialog.locator("#err")).to_contain_text("最低命中率与书面条件不一致")
        dialog.locator("[name=minHitPct]").fill("98")
        submit()
        expect(page.locator('tr[data-a="detail:0"]')).to_contain_text("待验证")
        action("go:rank")
        action("rankExample:0:2")
        submit()
        result = downstream("Q01")
        assert result["ver"] == 2 and len(result["runs"]) == 2
        assert result["runs"][0] == first["runs"][0]
        assert result["runs"][1]["ranking"]["limits"]["minHitPct"] == 98
        assert result["runs"][1]["status"] == "通过"
        expect(page.locator("main")).to_contain_text("当前结论")
        expect(page.locator("main")).to_contain_text("旧版")
        action("go:home")
        expect(page.locator("main")).to_contain_text("1 项必须条件未满足")
        assert not errors, errors
        browser.close()
        print("跨应用改口、优先级降级保护、历史证据导出和旧单拦截、新门槛复测通过")


if __name__ == "__main__":
    main()
