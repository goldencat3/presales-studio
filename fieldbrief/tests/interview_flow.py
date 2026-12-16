"""真实页面与回环接口。录音为合成静音，转写和提取由本机模拟响应完成。"""

import io
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import threading
from unittest.mock import patch
import wave

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server
from research_jobs import ResearchJobs

KEY = "fake-abcdefgh"
TRANSCRIPT = "演练客户要求在 8 秒内完成查询。需要新员工培训。"
EDITED = TRANSCRIPT.replace("8 秒", "3 秒")
ROWS = [
    dict(
        quote="演练客户要求在 3 秒内完成查询。",
        question="哪些查询需要在 3 秒内完成？",
        standard="约定范围内查询耗时不超过 3 秒。",
        method="提交审计查询并保留逐请求时间戳。",
        followup="请确认并发量与验收环境。",
        priority="必须",
    ),
    dict(
        quote="需要新员工培训。",
        question="培训涉及哪些部门？",
        standard="培训对象待确认",
        method="收集参训记录。",
        followup="请确认参训名单。",
        priority="建议",
    ),
]


def recording():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as out:
        out.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        out.writeframes(bytes(1600))
    return buf.getvalue()


def check_flow(page, url, output, transcribe, analyze):
    page.set_default_timeout(5000)
    errors, requests = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: requests.append((req.method, req.url)))
    page.goto(url)
    pop = page.locator("#pop")

    def act(action):
        page.locator(f'[data-a="{action}"]').first.click()

    def field(name):
        return pop.locator(f'[name="{name}"]')

    def submit():
        pop.locator('[type="submit"]').click()

    def approve(action):
        page.once("dialog", lambda dialog: dialog.accept())
        act(action)

    act("go:meet")
    act("interview:open")
    audio = recording()
    field("meetingAudio").set_input_files({
        "name": "演练录音.wav", "mimeType": "audio/wav", "buffer": audio,
    })
    page.once("dialog", lambda dialog: dialog.dismiss())
    act("interview:transcribe")
    transcribe.assert_not_called()
    approve("interview:transcribe")
    expect(field("meetingText")).to_have_value(TRANSCRIPT)
    transcribe.assert_called_once()
    assert audio in transcribe.call_args.args or audio in transcribe.call_args.kwargs.values()
    analyze.assert_not_called()
    field("meetingText").fill(EDITED)
    field("meetingName").fill("演练会议纪要")
    approve("interview:generate")
    expect(pop).to_contain_text("AI 草稿")
    analyze.assert_called_once()
    assert EDITED in analyze.call_args.args or EDITED in analyze.call_args.kwargs.values()
    expect(field("accept0")).to_be_checked()
    field("accept1").uncheck()
    field("quote0").fill("这段文字不存在于原始纪要。")
    submit()
    expect(pop.locator("#err")).to_contain_text("客户原话")
    field("quote0").fill(ROWS[0]["quote"])
    submit()
    expect(pop).to_be_hidden()
    expect(page.locator('tr[data-a="question:5"]')).to_contain_text("需追问")
    records = page.evaluate("proj().questions")
    assert len(records) == 6
    q = records[-1]
    assert (q["id"], q["state"], q["by"]) == ("Q06", "需追问", "")
    assert q["answer"] == ROWS[0]["quote"]
    assert q["ref"] == "演练会议纪要"
    for name in ("question", "standard", "method", "followup", "priority"):
        assert q[name] == ROWS[0][name], name
    stored = page.evaluate("JSON.stringify(localStorage) + JSON.stringify(sessionStorage)")
    for sensitive in (KEY, TRANSCRIPT, ROWS[1]["quote"]):
        assert sensitive not in stored

    act("go:report")
    with page.expect_download() as event:
        act("book")
    path = Path(output) / "访谈验收.xlsx"
    event.value.save_as(path)
    book = load_workbook(path, read_only=True)
    try:
        rows = list(book["需求验收表"].values)
        saved = [row for row in rows if "Q06" in row]
        assert len(saved) == 1, rows
        for value in ("需追问", q["answer"], q["standard"], q["method"], q["followup"]):
            assert value in saved[0], saved
        assert all(ROWS[1]["quote"] not in row for row in rows)
    finally:
        book.close()

    # 有模型配置时仍可用本地分句，正文不提交到服务端。
    act("go:meet")
    act("interview:open")
    local = "代理商不得查看内部折扣明细。"
    field("meetingText").fill(local)
    local_start = len(requests)
    act("interview:local")
    expect(pop).to_contain_text("本地分句")
    expect(field("quote0")).to_have_value(local)
    expect(field("priority0")).to_have_value("必须")
    submit()
    expect(pop).to_be_hidden()
    assert not any(method == "POST" for method, _ in requests[local_start:])
    assert all(address.startswith(url) for _, address in requests)
    transcribe.assert_called_once()
    analyze.assert_called_once()
    page.reload()
    act("go:meet")
    expect(page.locator('tr[data-a="question:6"]')).to_contain_text("需追问")
    assert page.evaluate("proj().questions.at(-1).answer") == local
    assert not errors, errors


def main():
    jobs = ResearchJobs(credentials=(KEY, ""))
    with (
        TemporaryDirectory() as output,
        patch("interview_ai.transcribe", return_value=TRANSCRIPT) as transcribe,
        patch("interview_ai.analyze", return_value=ROWS) as analyze,
        sync_playwright() as pw,
        server.make_personal_server(0, jobs=jobs) as svc,
    ):
        thread = threading.Thread(target=svc.serve_forever, daemon=True)
        thread.start()
        try:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            try:
                page = browser.new_page(viewport={"width": 1410, "height": 955})
                url = f"http://127.0.0.1:{svc.server_port}/"
                check_flow(page, url, output, transcribe, analyze)
            finally:
                browser.close()
        finally:
            svc.shutdown()
            thread.join()
    print("模拟转写、修订纪要、逐字核对、勾选保存、Excel 复读及本地分句通过")


if __name__ == "__main__":
    main()
