"""整合版或独立版的个人调研流程。真实回环 HTTP 与子进程，使用固定搜索和模型样本。"""

from pathlib import Path
import json
import os
import sys
import threading
from tempfile import TemporaryDirectory
from unittest.mock import patch
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server
from research_jobs import ResearchJobs

WORKER = """
from pathlib import Path
import json, sys, os, time
args = json.loads(sys.stdin.buffer.read().decode())
assert set(args) == {'topic','mode'}
assert os.environ['OPENAI_API_KEY'] == 'demo-openai-abc123'
if args['topic'] == '长时间调研':
    time.sleep(60)
first = dict(title='演练供应商甲', url='https://example.org/a', text='原文支持分部门检索。',
             quote='支持分部门检索', claim='支持分部门检索', kind='候选事实', field='权限', value='分部门')
second = dict(first, url='https://example.org/b', quote='不存在的引文', claim='只作参考')
report = dict(type='fieldbrief-1', engine='模拟研究服务', raw='模拟报告 <img src=x> ' + args['topic'],
              cards=[first, second], **args)
Path('result.json').write_text(json.dumps(report), encoding='utf-8')
"""


def main():
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        worker = Path(tmp) / "fake.py"
        worker.write_text(WORKER, encoding="utf-8")
        jobs = ResearchJobs(worker=worker, credentials=("", ""))
        def fake_manager(*, credentials=("", "")):
            return ResearchJobs(worker=worker, credentials=credentials)
        with patch("research_api.ResearchJobs", fake_manager), server.make_personal_server(0, jobs=jobs) as svc:
            threading.Thread(target=svc.serve_forever, daemon=True).start()
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width": 1410, "height": 955})
            page.set_default_timeout(5000)
            errs, calls = [], []
            page.on("pageerror", lambda err: errs.append(str(err)))
            page.on("request", lambda req: calls.append(req))
            url = "http://127.0.0.1:" + str(svc.server_port) + "/"
            page.goto(url)
            pop = page.locator("#pop")
            def act(name):
                page.locator('[data-a="' + name + '"]').first.click()
            def submit():
                pop.locator("[type=submit]").click()
            page.fill("#researchTopic", "权限")
            act("research:local")
            expect(pop).to_contain_text("项目资料摘录")
            submit()
            expect(page.locator("main")).to_contain_text("项目资料库 · 10")
            assert all("/api/research" not in req.url for req in calls)
            act("go:home")
            page.fill("#researchTopic", "访谈调研")
            act("research:online")
            expect(pop.locator("[name=topic]")).to_have_value("访谈调研")
            pop.locator("[name=openai]").fill("demo-openai-abc123")
            pop.locator("[name=tavily]").fill("demo-tavily-abc123")
            submit()
            expect(pop).to_contain_text("请先确认本次联网")
            assert not any(req.method == "POST" for req in calls)
            pop.locator("[name=consent]").check()
            submit()
            expect(pop).to_contain_text("模拟报告", timeout=9000)
            expect(pop.locator("img")).to_have_count(0)
            expect(pop).to_contain_text("待核原文")
            pop.locator("[name=use1]").uncheck()
            submit()
            expect(page.locator("main")).to_contain_text("项目资料库 · 11")
            assert page.evaluate("proj().cards.at(-1).review === '' && proj().studies.length === 2")
            assert "abc123" not in page.evaluate("JSON.stringify(localStorage) + JSON.stringify(sessionStorage)")
            page.reload()
            act("research:history")
            expect(pop).to_contain_text("访谈调研")
            act("close")
            page.fill("#researchTopic", "长时间调研")
            act("research:online")
            pop.locator("[name=consent]").check()
            submit()
            expect(pop).to_contain_text("长时间调研")
            act("close")
            page.reload()
            act("research:online")
            act("research:cancel")
            expect(pop).to_be_hidden()
            expect(page.locator('[data-a="research:online"]')).to_have_text("AI 联网调研")
            posted = [req.post_data_json for req in calls if req.url == url + "api/research" and req.method == "POST"]
            assert posted == [dict(topic=topic, mode="竞品比较", consent=True)
                              for topic in ("访谈调研", "长时间调研")]
            act("research:online")
            act("research:clear")
            submit()
            expect(pop).to_be_hidden()
            assert not svc.temporary
            assert all(req.url.startswith(url) for req in calls)
            assert not errs, errs
            browser.close()
            svc.shutdown()
    print("按主题调研、授权、选择入库、刷新与取消通过，搜索与模型为模拟响应")


if __name__ == "__main__":
    main()
