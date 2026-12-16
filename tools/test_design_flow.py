"""在真实本机服务内从候选方案走到验证报告，使用合成项目和模拟上游。"""
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import threading
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "fieldbrief"))
import server

BLACKLIST = ("岚桥制造", "徐清", "售后主管林女士", "代理商不能查看内部折扣，引用链接也不得打开内部资料。")
PLAN = "维修手册服务方案"


def upstream(base, model, key, task, text):
    assert task == "design" and key == "simulate-local"
    assert all(x not in text for x in BLACKLIST)
    request = json.loads(text)
    assert request["count"] == 1 and request["preference"] == "优先减少实施环节"
    assert [q["qid"] for q in request["requirements"]] == ["Q01", "Q05"]
    return json.dumps({"plans": [dict(name=PLAN, summary="按故障码检索，补充访问隔离。",
        steps="先核对授权，再用两组账号测试。", items=["BL-BASE", "GOV"], score=12,
        rows=[dict(qid="Q05", approach="限定代理商权限", risks="角色定义需核实"),
              dict(qid="Q01", approach="测试检索的召回结果", risks="需准备冻结样本")])]}, ensure_ascii=False)


def check(page, url, model, folder):
    errors, requests = [], []
    page.set_default_timeout(7000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append(r.url))
    page.goto(url)
    dialog = page.locator("#pop")

    def act(key):
        page.locator(f'[data-a="{key}"]').first.click()

    def field(key):
        return dialog.locator(f'[name="{key}"]')

    def submit():
        dialog.locator("[type=submit]").click()

    def download(name, fn):
        path = folder / name
        with page.expect_download(timeout=15000) as d:
            fn()
        d.value.save_as(path)
        return path

    act("go:design")
    act("design:map")
    field("w0").fill("40")
    submit()
    act("design:local")
    expect(dialog).to_contain_text("两套")
    submit()
    expect(page.locator(".design-grid > section")).to_have_count(2)
    workbook = load_workbook(download("compare.xlsx", lambda: act("design:book")))
    assert workbook.sheetnames == ["方案比较", "需求与实施", "组件边界"]
    rows = list(workbook["需求与实施"].values)
    assert len(rows) == 5 and rows[1][8] == 40 and rows[2][1] == "Q05"
    assert all(x not in str(rows) for x in BLACKLIST)
    workbook.close()
    act("design:export:0")
    packet = json.loads(download("plan.json", submit).read_text(encoding="utf-8"))
    assert packet["solution"]["version"] == 1 and len(packet["items"]) == 2
    assert all(x not in str(packet) for x in BLACKLIST)
    act("design:edit:0")
    field("summary").fill("为一线客服检索维修手册。")
    submit()
    expect(page.locator("main")).to_contain_text("第 2 版")
    act("design:ai")
    field("count").select_option("1")
    field("preference").fill("优先减少实施环节")
    submit()
    field("aiKey").fill("simulate-local")
    submit()
    expect(field("aiText")).to_have_value(re.compile(".*Q01", re.S))
    assert not model.called
    submit()
    expect(dialog).to_contain_text(PLAN)
    expect(dialog).to_contain_text("100 分")
    submit()
    expect(page.locator(".design-grid > section")).to_have_count(1)
    page.reload()
    act("go:design")
    expect(page.locator("main")).to_contain_text("第 3 版")
    act("privacy")
    field("noExternal").check()
    submit()
    act("design:ai")
    expect(field("noExternal")).to_be_checked()
    act("close")
    assert model.call_count == 1
    act("design:handoff:0")
    for name in BLACKLIST:
        expect(dialog).not_to_contain_text(name)
    submit()
    expect(dialog).to_contain_text("建立验证范围")
    submit()
    act("report:round")
    field("req1").uncheck()
    submit()
    act("go:report")
    report = page.locator(".poc-doc")
    expect(report).to_contain_text(PLAN)
    expect(report).to_contain_text("1 / 2")
    expect(report).not_to_contain_text("限定代理商权限")
    assert page.evaluate("proj().noExternal && proj().solution.version === 3")
    with ZipFile(download("one.pptx",lambda: act("briefing"))) as file:
        slides = " ".join("".join(ET.fromstring(file.read(n)).itertext()) for n in file.namelist()
                          if re.fullmatch(r"ppt/slides/slide\d+\.xml", n))
        assert PLAN in slides and "测试检索的召回结果" in slides
        assert all(x not in slides for x in (*BLACKLIST, "限定代理商权限", "角色定义需核实", "R02"))
    assert download("one.pdf",lambda:act("report:pdf")).read_bytes().startswith(b"%PDF-")
    act("report:scope")
    act("report:all")
    submit()
    expect(report).to_contain_text("限定代理商权限")
    act("other")
    act("go:design")
    act("design:map")
    field("w0").fill("12")
    submit()
    expect(page.locator("main")).to_contain_text("旧版已停止交接")
    expect(page.locator('[data-a="design:handoff:0"]')).to_have_count(0)
    assert not errors, errors
    assert all(address.startswith(url) for address in requests), requests
if __name__ == "__main__":
    with (TemporaryDirectory() as tmp, patch("model_gateway._chat", side_effect=upstream) as chat,
          sync_playwright() as pw, server.make_personal_server(0) as service):
        thread = threading.Thread(target=service.serve_forever, daemon=True)
        thread.start()
        try:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            try:
                check(browser.new_page(viewport={"width":1420,"height":960}),
                      f"http://127.0.0.1:{service.server_port}/", chat, Path(tmp))
            finally:
                browser.close()
        finally:
            service.shutdown()
            thread.join()
    print("本地及模拟 AI 方案、隐私限制、交接、分项与全部验证、PPT 和 PDF 导出通过")
