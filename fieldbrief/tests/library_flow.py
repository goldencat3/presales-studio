"""公司目录流程。调用本机回环服务，调研子进程和模型响应均为固定样本。"""

import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import threading
from unittest.mock import patch

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server
from research_jobs import ResearchJobs

COMPANY = "样例科技"
SECRET = "library-demo-key-only"
WORKER = """
import json, sys
from pathlib import Path
args = json.loads(sys.stdin.buffer.read().decode())
assert set(args) == {"topic", "mode"}
assert "样例科技" in args["topic"] and "岚桥" not in args["topic"]
available = dict(title="问答云", url="https://example.org/a", text="允许按故障编号检索厂家手册，限当年发行的版本。",
                 quote="按故障编号检索厂家手册", claim="未经核查的断言")
unselected = dict(title="未选服务", url="https://example.org/b", text="未经选择的原文不可外发。", quote="", claim="")
report = dict(type="fieldbrief-1", engine="模拟搜索", raw="调研草稿", cards=[available, unselected], **args)
Path("result.json").write_text(json.dumps(report), encoding="utf-8")
"""


def model_reply(base, model, key, task, text):
    assert task == "catalog" and key == SECRET and SECRET not in text
    assert COMPANY in text and "【S1】问答云" in text
    assert not any(s in text for s in ("岚桥", "未经核查", "未经选择", "调研草稿", "未选服务"))
    product = dict(name="问答云", line=COMPANY, type="产品", capabilities=["维修手册检索"],
                   source="S1", quote="按故障编号检索厂家手册", feature="按故障码搜索")
    fake = dict(product, name="未知产品", source="S2")
    return json.dumps({"items": [product, fake]}, ensure_ascii=False)


def check(page, service_url, model, tmp):
    errors, requests = [], []
    page.set_default_timeout(6000)
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda req: requests.append(req))
    page.goto(service_url)
    pop = page.locator("#pop")
    main = page.locator("main")

    def action(name):
        page.locator(f'[data-a="{name}"]').first.click()

    def submit():
        pop.locator("[type=submit]").click()

    def field(name):
        return pop.locator(f'[name="{name}"]')

    action("go:library")
    expect(main).to_contain_text("技术边界")
    expect(main).to_contain_text("适用场景")
    before = page.evaluate("SolutionUI.catalog(proj())")
    records = page.evaluate("[proj().docs,proj().cards,proj().tests]")
    page.fill("#libraryCompany", COMPANY)
    action("library:search")
    assert COMPANY in field("topic").input_value()
    submit()
    expect(pop.locator("#err")).to_contain_text("请先确认")
    assert not any(r.method == "POST" for r in requests)
    field("consent").check()
    submit()
    extract = pop.locator("#extractProducts")
    expect(extract).to_be_visible(timeout=9000)
    expect(field("use0")).not_to_be_checked()
    extract.click()
    expect(pop.locator("#err")).to_contain_text("勾选")
    field("use0").check()
    extract.click()
    field("aiKey").fill(SECRET)
    submit()
    expect(field("aiText")).to_be_visible()
    assert not model.called
    submit()
    expect(pop).to_contain_text("已跳过 1 项")
    expect(pop).not_to_contain_text("未知产品")
    expect(field("include0")).not_to_be_checked()
    expect(field("boundary0")).to_have_value("待核实")
    submit()
    expect(pop.locator("#err")).to_contain_text("请至少勾选一项")
    assert page.evaluate("SolutionUI.catalog(proj())") == before
    field("include0").check()
    field("boundary0").fill("仅限当年版本")
    submit()
    expect(pop).to_be_hidden()
    expect(main).to_contain_text("问答云")
    expect(main).to_contain_text("仅限当年版本")
    assert page.evaluate("proj().catalog.slice(0,-1)") == before
    assert page.evaluate("[proj().docs,proj().cards,proj().tests]") == records
    assert page.evaluate("!ResearchUI.active(proj())")
    item = page.evaluate("proj().catalog.at(-1)")
    assert item["quote"] == "按故障编号检索厂家手册"
    assert item["source"] == "https://example.org/a"
    assert model.call_count == 1
    assert SECRET not in page.evaluate("JSON.stringify(localStorage) + JSON.stringify(sessionStorage)")

    with page.expect_download() as download:
        action("solution:template")
    template = tmp / "template.xlsx"
    download.value.save_as(template)
    book = load_workbook(template)
    try:
        assert book.sheetnames == ["产品与服务", "填写说明"]
        assert [cell.value for cell in book.active[1]][-4:] == ["功能说明", "技术边界", "来源", "来源摘录"]
        book.active.append(["TEST-01", "交付辅导", "通用", "服务", "培训", "辅导新用户", "", "",
                            "组织现场培训", "限一课时", "样例手册", "可安排现场技术培训"])
        book.save(template)
    finally:
        book.close()
    with page.expect_file_chooser() as chooser:
        action("solution:import")
    chooser.value.set_files(template)
    expect(field("merge")).to_have_value("add")
    submit()
    expect(main).to_contain_text("交付辅导")
    assert page.evaluate("proj().catalog.at(-2)") == item
    page.reload()
    action("go:library")
    expect(main).to_contain_text("样例手册")
    action("privacy")
    field("noExternal").check()
    submit()
    expect(main).to_contain_text("查看隐私设置")
    count = len(requests)
    action("library:search")
    expect(field("noExternal")).to_be_checked()
    assert len(requests) == count
    assert all(r.url.startswith(service_url) for r in requests)
    assert not errors, errors


def main():
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        worker = Path(tmp) / "library_worker.py"
        worker.write_text(WORKER, encoding="utf-8")
        jobs = ResearchJobs(worker=worker, credentials=("mock-openai", "mock-tavily"))
        with (patch("model_gateway._chat", side_effect=model_reply) as model,
              server.make_personal_server(0, jobs=jobs) as service):
            thread = threading.Thread(target=service.serve_forever, daemon=True)
            thread.start()
            try:
                browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
                try:
                    check(browser.new_page(viewport={"width": 1420, "height": 980}),
                          f"http://127.0.0.1:{service.server_port}/", model, Path(tmp))
                finally:
                    browser.close()
            finally:
                service.shutdown()
                thread.join()
    print("公司调研、外发授权、来源筛选、引文核对、追加入库及 Excel 模板回填通过（模拟上游）")


if __name__ == "__main__":
    main()
