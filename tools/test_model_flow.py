"""整合版自带密钥，从同源页面到模型网关、单项验证摘要和清除凭据。上游全部模拟。"""

import json
import os
import re
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import threading
from unittest.mock import patch
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "fieldbrief"))
import server

SECRET = "key-for-local-test-only"
QUOTE = "代理商不得看到内部折扣。"
SUMMARY = "本次只验证供应商之间的资料隔离。"


def upstream(base, model, key, task, text):
    assert base == "https://api.deepseek.com"
    assert model == "my-own-model" and key == SECRET and SECRET not in text
    if task == "interview":
        assert text == QUOTE
        return json.dumps({"rows": [dict(quote=QUOTE, question="哪些角色需要隔离？",
            standard="禁止代理商查看内部折扣。", method="用授权测试账号核对结果。",
            followup="请提供角色范围。", priority="必须")]}, ensure_ascii=False)
    if task == "poc":
        assert "R02" in text and "R01" not in text and "R03" not in text
        assert "合成用例" not in text and "岚桥制造" not in text
        return SUMMARY
    if task == "research":
        assert "权限" in text and "【1】" in text
        return "请核对手册版本及原文。"
    if task == "selection":
        assert "重排序" in text and "权限边界" in text
        return "先核对权限证据。"
    assert task == "test"
    return "OK"


def check(page, url, model, folder):
    page.set_default_timeout(6000)
    errors, requests = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append(r.url))
    page.goto(url)
    dialog = page.locator("#pop")

    def act(key):
        page.locator(f'[data-a="{key}"]').first.click()

    def submit():
        dialog.locator("button[type=submit]").click()

    def field(key):
        return dialog.locator(f'[name="{key}"]')

    def allow(key):
        page.once("dialog", lambda d: d.accept())
        act(key)

    act("model:open")
    field("aiProvider").select_option("deepseek")
    field("aiModel").fill("my-own-model")
    field("aiKey").fill(SECRET)
    submit()
    expect(dialog.locator("#modelStatus")).to_contain_text("已保存")
    assert not model.called
    assert field("aiKey").input_value() == ""
    allow("model:test")
    expect(dialog.locator("#modelStatus")).to_contain_text("连接成功")
    act("close")
    page.reload()
    page.locator("#researchTopic").fill("权限")
    act("research:analyze")
    expect(field("aiText")).to_have_value(re.compile(".*权限", re.S))
    act("close")
    assert model.call_count == 1
    act("research:analyze")
    submit()
    expect(field("modelDraft")).to_have_value("请核对手册版本及原文。")
    act("close")
    act("go:matrix")
    act("solution:interpret")
    submit()
    expect(field("modelDraft")).to_have_value("先核对权限证据。")
    act("close")
    act("go:meet")
    # 读取已选模型失败时保留本地处理，避免切换到另一提供商。
    page.route("**/api/model", lambda route: route.fulfill(status=503, json={"error":"暂不可用"}))
    act("interview:open")
    expect(dialog.locator("#meetingConfig")).to_contain_text("可继续本地分句")
    expect(dialog.locator('[data-a="interview:generate"]')).to_have_count(0)
    expect(dialog.locator('[data-a="interview:local"]')).to_be_visible()
    act("close")
    page.unroute("**/api/model")
    act("interview:open")
    field("meetingText").fill(QUOTE)
    expect(dialog.locator("#meetingAI")).to_contain_text("my-own-model")
    allow("interview:generate")
    expect(field("quote0")).to_have_value(QUOTE)
    act("close")
    act("other")
    act("go:report")
    act("report:scope")
    act("report:none")
    field("req1").check()
    submit()
    act("report:ai")
    expect(field("aiText")).to_be_visible()
    submit()
    expect(field("reportText")).to_have_value(SUMMARY)
    expect(page.locator(".poc-doc")).not_to_contain_text(SUMMARY)
    field("reportText").fill(SUMMARY + "供客户核对。")
    submit()
    expect(page.locator(".poc-doc")).to_contain_text(SUMMARY + "供客户核对。")
    with page.expect_download() as d:
        act("briefing")
    d.value.save_as(folder / "summary.pptx")
    with ZipFile(folder / "summary.pptx") as deck:
        text = "".join("".join(ET.fromstring(deck.read(n)).itertext()) for n in deck.namelist()
                       if n.startswith("ppt/slides/slide") and n.endswith(".xml"))
        assert "供客户核对" in text and SECRET not in text and "R03" not in text
    act("report:scope")
    act("report:all")
    submit()
    expect(page.locator(".poc-doc")).not_to_contain_text(SUMMARY)
    act("model:open")
    act("model:clear")
    expect(dialog.locator('[data-a="model:test"]')).to_have_count(0)
    act("close")
    act("report:ai")
    expect(field("aiKey")).to_be_visible()
    assert model.call_count == 5
    assert all(address.startswith(url) for address in requests), requests
    storage = page.evaluate("JSON.stringify(localStorage)+JSON.stringify(sessionStorage)")
    assert SECRET not in storage and SUMMARY not in storage
    assert not errors, errors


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
    print("自带 API 模拟连接、取消外发、四种任务、范围变更、草稿确认及清除密钥通过")
