"""在临时测试库中用 Chromium 验证真实界面、版本冲突和交付文件。"""

from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import sys, threading, os, secrets, zipfile, json, subprocess

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root))
import server

is_field = (root / "research.py").exists()
with TemporaryDirectory() as tmp, sync_playwright() as pr:
    work = Path(tmp)
    dbpath = work / "test.db"
    service = server.make_server(dbpath)
    password = secrets.token_urlsafe(18)
    for name, role in [("测试主管", "admin"), ("同事", "member"), ("观察", "viewer")]:
        server.put_user(dbpath, name, password, role)
    threading.Thread(target=service.serve_forever, daemon=True).start()
    browser = pr.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    err = []

    def goto(name):
        page = browser.new_page(viewport={"width": 1440, "height": 970})
        page.set_default_timeout(3500)
        page.on("pageerror", lambda e: err.append(str(e)))
        page.on(
            "console", lambda e: print(e.text[:140]) if e.type == "warning" else None
        )
        page.goto("http://127.0.0.1:" + str(service.server_port) + "/")
        page.fill("[name=name]", name)
        page.fill("[name=password]", password)
        page.click("#auth button")
        page.wait_for_selector("main")
        return page

    p = goto("测试主管")

    def a(action, page=None):
        current = page or p
        current.locator('[data-a="' + action + '"]').first.click()
        current.wait_for_timeout(60)

    def v(key, value):
        p.fill("#pop [name=" + key + "]", value)

    def ok(page=None):
        current = page or p
        current.click("#pop [type=submit]")
        current.wait_for_timeout(200)

    def save(action, path):
        with p.expect_download() as event:
            a(action)
        event.value.save_as(path)

    def upload(action, path):
        with p.expect_file_chooser() as ev:
            a(action)
        ev.value.set_files(path)
        p.wait_for_timeout(250)

    def check(t):
        assert t in p.inner_text("body"), (t, err, p.inner_text("body")[-500:])

    if os.getenv("CAPTURE_PREVIEW"):
        p.screenshot(path=str(root / "docs/dashboard.png"))
    p2 = goto("同事")
    a("go:config")
    a("projectEdit")
    v("owner", "甲方负责人")
    ok()
    a("go:config", p2)
    a("projectEdit", p2)
    p2.fill("#pop [name=owner]", "并发修改")
    ok(p2)
    assert "发现更新" in p2.inner_text("body"), p2.inner_text("body")[-500:]
    a("reload", p2)
    p2.wait_for_selector("main")
    assert "甲方负责人" in p2.inner_text("main")
    p2.close()
    a("versions")
    check("更新项目资料")
    a("close")
    if is_field:
        a("go:matrix")
        if os.getenv("CAPTURE_PREVIEW"):
            p.screenshot(path=str(root / "docs/workflow.png"))
        a("cost")
        v("volume", "70000")
        ok()
        check("70,000")
        a("criterion:1")
        p.select_option("#pop [name=rate0]", label="满足")
        v("why0", "完成文档与实施交付对照")
        ok()
        check("更新比较维度")
        a("go:sources")
        p.fill("[name=keywords]", "权限")
        p.click("#searchDocs button")
        check("提取为主张")
        a("candidate:0")
        check("逐字命中")
        a("close")
        a("source:0")
        a("revise:0")
        v("text", "更新的检索规则。")
        ok()
        check("新旧资料差异")
        ok()
        check("引文缺失")
        a("card:0")
        p.select_option("[name=reviewMode]", label="已核原文和适用范围")
        ok()
        check("不能列为事实")
        a("close")
        a("go:home")
        a("sdk")
        upload("sdkin", root / "examples/sdk-replay.json")
        ok()
        check("EAS")
        a("go:meet")
        a("question:1")
        p.select_option("[name=state]", label="已确认")
        ok()
        check("需要客户原话")
        v("answer", "优先保证首条命中")
        v("by", "模拟客服主管 12月")
        ok()
        check("已确认 3")
        a("go:report")
        save("handout", work / "handoff.json")
        assert len(json.loads((work / "handoff.json").read_text())["items"]) == 5
    else:
        import csv
        from openpyxl import load_workbook

        a("go:home")
        a("go:execute")
        check("2 项必须条件待解决")
        check("对照原始请求清单")
        save("executionBook", work / "plan.xlsx")
        book = load_workbook(work / "plan.xlsx")
        assert book.sheetnames == ["执行计划", "R01-性能", "R03-功能", "R08-功能"]
        for sheet in (book["R01-性能"], book["R03-功能"]):
            sheet["B6"], sheet["D6"] = "模拟 UAT 版本 2", "演练工单 T-04"
        book["R03-功能"].append(["模拟检查 38 条", "通过"])
        with (root / "examples/round-2.csv").open(encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                book["R01-性能"].append([row[k] for k in ("timeStamp", "label", "elapsed", "success")])
        book.save(work / "results.xlsx")
        book.close()
        upload("loadResult:2", work / "results.xlsx")
        assert p.input_value("#pop [name=observed]") == "模拟检查 38 条"
        assert p.input_value("#pop [name=status]") == "通过"
        a("close")
        upload("loadResult:0", work / "results.xlsx")
        check("2131")
        assert p.input_value("#pop [name=env]") == "模拟 UAT 版本 2"
        assert p.input_value("#pop [name=evidence]") == "演练工单 T-04"
        a("close")
        assert p.evaluate("Bridge.decision(proj()).pending.length === 2")
        a("go:lab")
        if os.getenv("CAPTURE_PREVIEW"):
            p.screenshot(path=str(root / "docs/workflow.png"))
        check("4460 ms")
        upload("test:0", root / "examples/round-2.csv")
        check("2131")
        ok()
        check("第 2 轮")
        a("go:home")
        check("1 项必须条件未满足")
        a("test:2")
        v("env", "UAT")
        v("observed", "38 条通过")
        v("evidence", "T-03")
        p.select_option("#pop [name=status]", label="通过")
        ok()
        check("需确认剩余风险")
        a("go:lab")
        a("edit:0")
        v("owner", "模拟跟进人")
        ok()
        assert p.evaluate("proj().rows[0].ver === 1 && Bridge.status(proj().rows[0]) === '通过'")
        a("edit:0")
        v("p95Ms", "2000")
        ok()
        a("go:home")
        check("1 项必须条件未满足")
        a("go:lab")
        a("edit:0")
        v("confirmed", "模拟客户 · 复核纪要 02")
        ok()
        check("P95 上限与书面条件不一致")
        v("standard", "审计查询 · P95 ≤ 2 秒，错误率 ≤ 1%，至少 100 条。")
        ok()
        a("sample:0:2")
        check("2131")
        ok()
        assert p.evaluate("Bridge.status(proj().rows[0]) === '未通过'")
        a("edit:0")
        v("standard", "审计查询 · P95 ≤ 2 秒，错误率 ≤ 1%，至少 100 条，固定环境。")
        ok()
        assert p.evaluate("Bridge.status(proj().rows[0]) === '待澄清'")
        a("go:kb")
        p.locator("#azureCheck summary").click()
        a("timeout")
        a("go:report")
        a("sign")
        check("人工核查")
        a("go:kb")
        a("verifyTools")
        v("fallback", "测试记录11")
        ok()
        a("go:report")
        a("sign")
        v("note", "仍未解除阻塞")
        ok()
        check("已复核")
        # 报告所属客户变化使原签核失效，再次复核后继续验证纪要变更。
        a("go:config")
        a("projectEdit")
        v("client", "岚桥制造 · 演练部门")
        ok()
        a("go:report")
        check("待复核")
        a("sign")
        v("note", "已核对修订后的客户名称")
        ok()
        check("已复核")
        a("go:home")
        a("parse")
        ok()
        check("候选需求")
        ok()
        check("尽快")
        a("go:report")
        check("待复核")
    save("book", work / "test.xlsx")
    assert zipfile.ZipFile(work / "test.xlsx").testzip() == None
    save("md", work / "report.md")
    save("backup", work / "data.json")
    a("go:config")
    upload("restore", work / "data.json")
    ok()
    a("go:meet" if is_field else "go:kb")
    a("advisor")
    save("advout", work / "request.json")
    subprocess.run(
        [
            sys.executable,
            str(root / "analyst.py"),
            str(work / "request.json"),
            "--out",
            str(work / "response.json"),
        ],
        check=True,
    )
    upload("advin", work / "response.json")
    check("辅助复核")
    a("close")
    a("go:home")
    upload("handoff", root / "examples/fieldbrief-handoff.json")
    ok()
    check("搜索结果测试")
    a("rankExample:0:1")
    check("第 6 位")
    ok()
    a("rankExample:0:2")
    check("100.0%")
    ok()
    a("go:home")
    check("1 项必须条件未满足")
    j = json.loads(
        (root / "examples/fieldbrief-handoff.json").read_text(encoding="utf-8")
    )
    j["items"][0]["standard"] = "新的门槛需要核查"
    revision = work / "revision.json"
    revision.write_text(json.dumps(j), encoding="utf-8")
    upload("handoff", revision)
    check("核对访谈变更")
    ok()
    check("待澄清")
    assert p.evaluate(
        "proj().rows[0].ver===2&&proj().rows[0].runs.length===2&&!proj().rows[0].confirmed"
    )
    a("new")
    v("name", "新客户")
    v("client", "客户名")
    if is_field:
        v("goal", "新方案")
    ok()
    check("新客户")
    a("projects")
    a("select:0")
    p.reload()
    p.wait_for_selector("main")
    for dest in p.locator('aside .nav[data-a^="go:"]').evaluate_all(
        "(items)=>items.map(el=>el.dataset.a)"
    ):
        a(dest)
        for width in [390, 1350]:
            p.set_viewport_size({"width": width, "height": 900})
            assert p.evaluate("document.documentElement.scrollWidth") <= width, (
                width,
                dest,
            )
    p = goto("观察")
    a("go:config")
    a("projectEdit")
    ok()
    check("只读")
    assert not err, err
    print("团队场景与浏览器流程通过", root.name)
    browser.close()
    service.shutdown()
    service.server_close()
