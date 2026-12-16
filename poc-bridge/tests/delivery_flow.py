"""下载并独立复读客户版 HTML 及 PPTX，核对复测前后的结果和内部字段边界。"""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_deck(path, count, p95):
    with ZipFile(path) as deck:
        assert deck.testzip() is None
        for name in deck.namelist():
            if name.endswith((".rels", ".xml")):
                ET.fromstring(deck.read(name))
        slides = [f for f in deck.namelist() if f.startswith("ppt/slides/slide") and f.endswith(".xml")]
        assert len(slides) == count
        texts = [" ".join(ET.fromstring(deck.read(f)).itertext()) for f in slides]
        assert all("合成演练" in t for t in texts)
        content = "\n".join(texts)
        assert "暂缓交付" in content and str(p95) + " ms" in content
        assert "round-1.csv" not in content and "仅内部" not in content
        return content


def run(browser, folder):
    page = browser.new_page(viewport={"width": 1344, "height": 900})
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto((ROOT / "index.html").as_uri())

    def click(key):
        page.locator(f'[data-a="{key}"]').first.click()

    def download(key, name):
        with page.expect_download() as event:
            click(key)
        path = folder / name
        event.value.save_as(path)
        return path

    click("go:report")
    report = page.locator(".poc-doc")
    expect(report).to_contain_text("2 项必须条件未满足")
    first = page.evaluate("proj().rows[0].runs[0].result.p95")
    count = page.evaluate("Briefing.slides(proj()).length")
    before = check_deck(download("briefing", "首测.pptx"), count, first)
    assert "2 / 5" in before
    click("go:execute")
    click("sample:0:2")
    page.click("#pop [type=submit]")
    click("go:report")
    expect(report).to_contain_text("1 项必须条件未满足")
    expect(report).to_contain_text("2131 ms")
    count = page.evaluate("Briefing.slides(proj()).length")
    after = check_deck(download("briefing", "复测.pptx"), count, 2131)
    assert "1 / 5" in after and str(first) + " ms" not in after
    path = download("validationReport", "复测.html")
    viewer = browser.new_page(viewport={"width": 375, "height": 800})
    viewer.goto(path.as_uri())
    text = viewer.inner_text("body")
    assert "2131 ms" in text and "38 条中缺少一条" in text and "暂缓交付" in text
    assert "合成演练" in text and "round-1.csv" not in text
    assert not viewer.locator("script, iframe, img, link").count()
    assert viewer.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.evaluate("""() => {
      const p=proj();
      p.client='<img src=x onerror=alert(1)>';
      p.rows[0].source='仅内部'; p.rows[0].runs.at(-1).evidence='仅内部';
      p.rows[0].ver++;
      p.rows[1].runs.at(-1).observed='token=unwanted';
    }""")
    changed = download("validationReport", "新版.html").read_text(encoding="utf-8")
    assert "&lt;img" in changed and "<img" not in changed
    assert "仅内部" not in changed and "2131 ms" not in changed and "unwanted" not in changed
    assert "本版本尚未执行" in changed
    assert not errors, errors
    print(f"验证报告与 {count} 页可编辑 PPTX 下载复读通过，复测后 P95 从 {first} 降至 2131 ms，仍有 1 项阻塞")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        run(browser, Path(tmp))
        browser.close()
