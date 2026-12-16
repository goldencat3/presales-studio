"""真实离线入口切换单项、多项与全部，核对客户版网页、PPT、PDF 及原始项目隔离。"""
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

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
    assert not errors, errors
    print("离线报告单选、多选、全选和空选保护通过，网页、PPTX、PDF 均遵循当前范围")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            run(browser, Path(tmp))
        finally:
            browser.close()
