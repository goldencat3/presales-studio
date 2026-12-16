"""仅使用合成数据，在离线页面核验拜访、客户澄清、修订和验收表。"""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_flow(page, output):
    page.set_default_timeout(5000)
    errors, requests = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: requests.append((req.method, req.url)))
    page.goto((ROOT / "index.html").as_uri())
    pop = page.locator("#pop")

    def act(action):
        page.locator(f'[data-a="{action}"]').first.click()

    def field(name):
        return pop.locator(f'[name="{name}"]')

    def submit():
        pop.locator('[type="submit"]').click()
        expect(pop).to_be_hidden()

    def download(name, key=None):
        with page.expect_download() as event:
            if key:
                act(key)
            else:
                submit()
        path = output / (name + ".xlsx")
        event.value.save_as(path)
        return load_workbook(path)

    def feedback():
        with page.expect_file_chooser() as chooser:
            act("discovery:feedback")
        chooser.value.set_files(str(output / "反馈.xlsx"))

    act("go:meet")
    act("discovery:visit")
    field("trigger").fill("内部摘要")
    for key, value in zip(("actor", "input", "work", "output", "exception"),
                          ("客服", "工单", "查询设备", "交售后", "转人工")):
        field(key + "0").fill(value)
    act("discovery:step")
    field("actor1").fill("售后")
    book = download("拜访记录", "discovery:notes")
    assert book.sheetnames == ["拜访提纲", "业务流程"]
    assert book["拜访提纲"]["D3"].value == "内部摘要"
    assert book["业务流程"]["F2"].value == "转人工"
    assert book["业务流程"]["B3"].value == "售后"
    book.close()
    book = download("空白", "discovery:blank")
    assert not book["拜访提纲"]["D3"].value
    assert not book["业务流程"]["B3"].value
    book.close()
    submit()
    assert len(page.evaluate("proj().discovery.steps")) == 2

    act("interview:open")
    field("meetingName").fill("小顾内部访谈")
    field("meetingText").fill("小顾 13911112222 说岚桥制造在 3 秒内完成查询。")
    field("maskTerms").fill("小顾")
    act("interview:redact")
    cleaned = field("meetingText").input_value()
    assert "3 秒" in cleaned and all(s not in cleaned for s in ("小顾", "13911112222", "岚桥制造"))
    assert "小顾" not in field("meetingName").input_value()
    assert not field("maskTerms").input_value()
    field("meetingText").fill(cleaned + "查询目前耗时不超过 9 秒。命中率不低于 95%。")
    act("interview:local")
    assert "3 秒内" in field("standard0").input_value()
    assert "9 秒" not in field("standard1").input_value()
    assert "95%" in field("standard2").input_value()
    field("accept1").uncheck()
    field("accept2").uncheck()
    field("question0").fill("设备甲的查询时间是多少？")
    field("standard0").fill("设备甲查询应在 3 秒内完成。")
    field("method0").fill("徐清提供 20 个样本，记录耗时。")
    field("followup0").fill("内部追问")
    submit()
    act("discovery:clarify")
    field("mask").fill("设备甲")
    act("discovery:none")
    expect(pop.locator('[type="submit"]')).to_be_disabled()
    field("send3").check()
    expect(pop.locator(".scope-list")).not_to_contain_text("设备甲")
    book = download("澄清")
    assert book.sheetnames == ["需求澄清表"]
    sheet = book.active
    rows = list(sheet.values)
    assert len(rows) == 2 and rows[1][0] == "Q06" and "合成演练" in rows[0][0]
    assert "20 个样本" in rows[1][4] and "3 秒" in rows[1][3]
    private = ("设备甲", "小顾", "徐清", "岚桥制造", "13911112222", "内部摘要", "内部访谈",
               "内部追问", cleaned, "确认人记录", page.evaluate("proj().id"))
    assert all(s not in str(rows) for s in private), rows
    sheet["G2"] = "客服期望在 2 秒内完成"
    sheet["H2"] = "查询应在 2 秒内完成。"
    book.save(output / "反馈.xlsx")
    book.close()

    feedback()
    expect(pop).to_contain_text("核对客户反馈")
    expect(field("use0")).not_to_be_checked()
    field("use0").check()
    submit()
    q = page.evaluate("proj().questions.at(-1)")
    assert q["answer"] == "客服期望在 2 秒内完成"
    assert q["standard"] == "查询应在 2 秒内完成。"
    assert q["state"] == "需追问" and not q["by"] and q["revision"] == 2
    assert q["history"][0]["answer"] == cleaned
    feedback()
    expect(page.locator("#toast")).to_contain_text("版本")
    assert page.evaluate("proj().questions.at(-1)") == q
    act("question:5")
    field("by").fill("确认人记录")
    field("state").select_option("已确认")
    submit()
    page.reload()
    act("go:meet")
    act("discovery:approved")
    field("mask").fill("设备甲")
    book = download("客户版")
    assert book.sheetnames == ["需求验收表"]
    final = list(book.active.values)
    book.close()
    assert [r[0] for r in final[1:]] == ["Q01", "Q05", "Q06"]
    assert str(final[-1][1]) == "3" and final[-1][3] == q["standard"]
    assert "20 个样本" in final[-1][4] and "待验证" in final[-1][6]
    assert all(s not in str(final) for s in (*private, q["answer"], "林女士")), final
    stored = page.evaluate("JSON.stringify(localStorage)")
    assert "13911112222" not in stored and "小顾" not in stored
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not any(method == "POST" or url.startswith("http") for method, url in requests)
    assert not errors, errors


if __name__ == "__main__":
    with TemporaryDirectory() as folder, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            check_flow(browser.new_page(viewport={"width": 1410, "height": 955}), Path(folder))
        finally:
            browser.close()
    print("拜访记录、脱敏、澄清表回填、修订防覆盖与客户验收表通过")
