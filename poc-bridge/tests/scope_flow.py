"""真实离线入口切换单项、多项与全部，核对客户版网页、PPT、PDF 及原始项目隔离。"""
import json
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def read_deck(path):
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        parts = [n for n in archive.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)]
        assert parts
        slides = [" ".join(ET.fromstring(archive.read(n)).itertext()) for n in parts]
        assert all("合成演练" in slide for slide in slides)
        return "\n".join(slides)


def check_pdf(path):
    data = path.read_bytes()
    assert data.startswith(b"%PDF-") and data.rstrip().endswith(b"%%EOF")
    offset = int(re.search(rb"startxref\s+(\d+)\s+%%EOF\s*$", data).group(1))
    assert data[offset:].startswith(b"xref")
    count = int(re.search(rb"/Type /Pages /Count (\d+)", data).group(1))
    assert count >= 1 and data.count(b"/Type /Page ") == count
    assert data.count(b"/Subtype /Image") == data.count(b"/DCTDecode") == count
    assert data.count(b"stream\n\xff\xd8") == count


def run(browser, folder):
    page = browser.new_page(viewport={"width": 1400, "height": 980})
    page.set_default_timeout(6000)
    viewer = browser.new_page()
    errors = []
    for tab in (page, viewer):
        tab.on("pageerror", lambda err: errors.append(str(err)))
    page.goto((ROOT / "index.html").as_uri())

    def click(key):
        page.locator(f'[data-a="{key}"]').first.click()

    def download(key, basename, suffix):
        with page.expect_download(timeout=15000) as event:
            click(key)
        assert event.value.suggested_filename.endswith(suffix)
        path = folder / (basename + suffix)
        event.value.save_as(path)
        return path

    click("go:report")
    scope = page.locator("#pop")
    submit = scope.locator("#dialogform [type=submit]")
    report = page.locator("main .poc-doc")
    expect(report).to_be_visible()
    original = page.evaluate("JSON.stringify(proj())")
    titles = page.evaluate("Object.fromEntries(proj().rows.map(r=>[r.key,r.title]))")
    assert list(titles) == [f"R{i:02d}" for i in range(1, 9)]
    assert page.evaluate("Bridge.status(proj().rows[1])") == "通过"
    # PDF 为逐页图像。除复读文件结构外，旁听实际写入画布的文字，原样调用浏览器绘图。
    page.evaluate("""() => {
      window.pdfLines = [];
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(...args) {
        window.pdfLines.push(args[0]);
        return draw.apply(this, args);
      };
    }""")

    def select(keys):
        click("report:scope")
        expect(scope).to_be_visible()
        click("report:none")
        expect(submit).to_be_disabled()
        expect(scope.locator('input[type="checkbox"]:checked')).to_have_count(0)
        if len(keys) == len(titles):
            click("report:all")
        else:
            for key in keys:
                scope.locator(f'input[name="req{list(titles).index(key)}"]').check()
        expect(scope.locator('input[type="checkbox"]:checked')).to_have_count(len(keys))
        expect(submit).to_be_enabled()
        submit.click()
        expect(scope).to_be_hidden()
        expect(report).to_be_visible()
        assert page.evaluate("ReportUI.scope(proj()).rows.map(r=>r.key)") == keys
        assert page.evaluate("JSON.stringify(proj())") == original

    def verify(keys, basename):
        select(keys)
        label = f"仅选定 {len(keys)} / 8 项" if len(keys) < 8 else "全部 8 项"
        html = download("validationReport", basename, ".html")
        viewer.goto(html.as_uri())
        deck = read_deck(download("briefing", basename, ".pptx"))
        page.evaluate("window.pdfLines.length = 0")
        check_pdf(download("report:pdf", basename, ".pdf"))
        pdf = "\n".join(page.evaluate("window.pdfLines"))
        assert not viewer.locator("script, iframe, object").count()
        for kind, text in [("预览", report.inner_text()), ("网页", viewer.inner_text("body")),
                           ("PPT", deck), ("PDF", pdf)]:
            compact = re.sub(r"\s+", "", text)
            origin = (basename, kind)
            assert re.sub(r"\s+", "", label) in compact, origin
            assert "合成演练" in compact and "round-1.csv" not in compact, origin
            assert set(re.findall(r"R[0-9]{2}", compact)) == set(keys), origin
            for key, title in titles.items():
                assert (title in compact) == (key in keys), (origin, key)
            if keys == ["R02"]:
                assert "可行" in compact and "4460" not in compact, origin
                assert "暂缓交付" not in compact and "达到验收条件" not in compact, origin
            else:
                assert "4460" in compact, origin
            if len(keys) == 8:
                assert "暂缓交付" in compact, origin
        assert page.evaluate("JSON.stringify(proj())") == original

    verify(["R02"], "已通过的单项")
    verify(["R01", "R03"], "两项待整改")
    verify(list(titles), "全部需求")

    # 在独立产品入口接收方案，验证项目编号、执行范围和交付文件使用同一个版本。
    items = [
        dict(id=f"Q{i}", question=text, answer=text, by="已记录确认", state="已确认", revision=1,
             priority="必须", standard=text + "样本全部通过", method="抽查" + text + "样本")
        for i, text in enumerate(["权限同步", "工单关联", "知识检索"])
    ]

    def accept(version):
        click("go:home")
        packet = dict(type="fieldbrief-handoff-2", id="offline-design-A", client="客户项目",
                      owner="售前负责人", name="服务台 · 验证", demo=True, noExternal=True, items=items,
                      solution=dict(id="A", name="服务台", version=version, components=["全套产品"],
                                    summary="内部方案摘要", items=[
                                        dict(qid=q["id"], approach=q["question"] + "实施说明", risks="内部风险")
                                        for q in items]))
        with page.expect_file_chooser() as event:
            click("handoff")
        event.value.set_files({"name": "方案.json", "mimeType": "application/json",
                               "buffer": json.dumps(packet, ensure_ascii=False).encode()})
        expect(scope).to_contain_text(f"服务台 · 方案 v{version}")
        submit.click()
        expect(scope).to_be_hidden()
        expect(page.locator("main")).to_contain_text("工单关联实施说明")
        assert page.evaluate("proj().noExternal")

    accept(1)
    click("report:round")
    click("report:none")
    expect(submit).to_be_disabled()
    scope.locator('[name="req1"]').check()
    submit.click()
    expect(page.locator("main")).not_to_contain_text("权限同步")
    expect(page.locator("main")).to_contain_text("本轮 1 / 3 项")
    book = load_workbook(download("executionBook", "单项方案", ".xlsx"))
    assert book.sheetnames == ["执行计划", "R02-功能"]
    assert book["执行计划"].max_row == 2
    assert "工单关联实施说明" in next(book["执行计划"].iter_rows(min_row=2, values_only=True))
    book.close()
    for result in ["未通过", "通过"]:
        click("test:1")
        for key, value in dict(env="验证环境", observed="实测记录" + result, evidence="内部证据").items():
            scope.locator(f'[name="{key}"]').fill(value)
        scope.locator('[name="status"]').select_option(result)
        submit.click()
        expect(scope).to_be_hidden()
        expect(page.locator("main")).to_contain_text("本轮 1 / 3 项")
    click("go:report")
    expect(report).to_contain_text("所选需求已验证可行")
    page.evaluate("window.pdfLines.length = 0")
    check_pdf(download("report:pdf", "服务台", ".pdf"))
    for text in [report.inner_text(), download("validationReport", "服务台", ".html").read_text(encoding="utf-8"),
                 read_deck(download("briefing", "服务台", ".pptx")), " ".join(page.evaluate("window.pdfLines"))]:
        for expected in ["方案 v1", "工单关联实施说明", "抽查工单关联样本", "实测记录通过", "仅选定 1 / 3 项"]:
            assert expected in text, expected
        for private in ["内部风险", "内部证据", "全套产品", "内部方案摘要", "权限同步", "知识检索", "实测记录未通过"]:
            assert private not in text, private
    accept(2)
    assert page.evaluate("proj().rows.every(r=>!r.runs.length)")
    assert page.evaluate("db.projects.some(p=>p.supersededBy===2 && p.rows[1].runs.length===2)")
    assert not errors, errors
    print("离线方案分版、单项复测和范围选择通过，Excel、网页、PPTX、PDF 均遵循当前范围")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            run(browser, Path(tmp))
        finally:
            browser.close()
