"""用独立离线页面完成维度扩展、选型、组合校验、工作簿复读及目录更新。"""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright


def main():
    root = Path(__file__).resolve().parents[1]
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        context = browser.new_context(viewport={"width": 1400, "height": 980})
        page = context.new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto((root / "index.html").as_uri())
        dialog = page.locator("#pop")
        main_view = page.locator("main")

        def action(key):
            page.locator(f'[data-a="{key}"]').first.click()

        def submit():
            dialog.locator("[type=submit]").click()
            expect(dialog).to_be_hidden()

        def download(key, filename):
            with page.expect_download() as event:
                action(key)
            path = Path(tmp) / filename
            event.value.save_as(path)
            return path

        def upload(path):
            with page.expect_file_chooser() as files:
                action("solution:import")
            files.value.set_files(path)
            expect(dialog).to_contain_text("核对目录")

        action("go:matrix")
        assert page.evaluate("Field.score(proj(), 0).lo") == 25
        action("solution:dimensions")
        row = dialog.locator("tr").filter(has_text="实施周期")
        row.locator('[name^="add"]').check()
        row.locator('[type="number"]').fill("20")
        row.locator('[name^="must"]').check()
        submit()
        assert page.evaluate(
            "proj().tests.some(t => t.field === '实施周期' && t.weight === 20 && t.must)"
        )

        action("solution:recommend")
        expect(dialog).to_contain_text("加权覆盖")
        expect(dialog).to_contain_text("知识库实施服务")
        expect(dialog).to_contain_text("搜索集成实施服务")
        dialog.locator("[name=plan0]").fill("演练甲")
        dialog.locator("[name=plan1]").fill("演练乙")
        submit()
        expect(main_view).to_contain_text("演练甲")
        assert page.evaluate(
            "proj().tests.every(t => t.scores.every(r => r.rating === '待验证'))"
        )
        assert page.evaluate("proj().costNeedsReview && Field.score(proj(), 0).lo === 0")
        before = page.evaluate("proj().bundles")
        assert "BL-BASE" in before[0]["items"] and "AZ-BASE" in before[1]["items"]

        # 实时提示和保存校验都要阻止互斥或不可执行的组合。
        action("solution:manual:0")
        expect(dialog.locator("#bundle0")).to_contain_text("加权覆盖")
        second_product = dialog.locator("[name=pick0_1]")
        second_product.check()
        expect(dialog.locator("#bundle0")).to_contain_text("互斥")
        dialog.locator("[type=submit]").click()
        expect(dialog.locator("#err")).to_contain_text("互斥")
        assert page.evaluate("proj().bundles") == before
        second_product.uncheck()
        expect(dialog.locator("#err")).to_be_empty()
        dialog.locator("[name=pick0_0]").uncheck()
        expect(dialog.locator("#bundle0")).to_contain_text("需要")
        dialog.locator("[name=pick0_0]").check()
        dialog.locator("[name=pick0_7]").check()  # 增加通用客服培训
        submit()
        after = page.evaluate("proj().bundles")
        assert "TRAIN" in after[0]["items"] and after[1] == before[1]

        action("go:report")
        workbook = load_workbook(download("book", "comparison.xlsx"), read_only=True)
        try:
            rows = list(workbook["方案组合"].iter_rows(min_row=2, values_only=True))
            assert len(rows) == sum(len(b["items"]) for b in after)
            assert {r[0] for r in rows} == {"演练甲", "演练乙"}
            assert any("客服培训服务" in r and "演练甲" in r for r in rows)
            assert not any("客服培训服务" in r and "演练乙" in r for r in rows)
            assert all(any("加权覆盖" in str(v) for v in r) for r in rows)
        finally:
            workbook.close()

        action("go:matrix")
        action("solution:catalog")
        exported = download("solution:export", "catalog.xlsx")
        action("close")
        upload(exported)
        submit()
        assert page.evaluate("proj().bundles") == after
        assert page.evaluate("proj().catalog.length") == 8

        # 只改甲方案独有的产品。导入前预览，导入后乙方案与原始证据仍可用。
        changed = Path(tmp) / "revised.csv"
        example = (root / "examples/产品与服务目录.csv").read_text(encoding="utf-8-sig")
        changed.write_text(
            example.replace("知识库实施服务", "知识库实施服务新版"), encoding="utf-8-sig"
        )
        upload(changed)
        expect(dialog).to_contain_text("知识库实施服务新版")
        assert page.evaluate("proj().bundles") == after
        submit()
        assert page.evaluate("proj().bundles") == [None, after[1]]
        assert page.evaluate("proj().cards.length === 10 && proj().docs.length === 10")
        assert not errors, errors
        context.close()
        browser.close()
        print("方案推荐、扩展维度、组合校验、导入目录与工作簿复读通过")


if __name__ == "__main__":
    main()
