"""使用独立的假供应商进程，不请求模型、搜索或项目文件。"""

import json
import os
import shutil
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from research_jobs import JobError, ResearchJobs


FAKE = """
import json
import os
import sys
import time
from pathlib import Path

data = json.loads(sys.stdin.buffer.read().decode('utf-8'))
assert set(data) == {"topic", "mode"}
assert "PRESALES_DB" not in os.environ
topic = data["topic"]
if topic == "模拟失败":
    print(os.environ["OPENAI_API_KEY"], file=sys.stderr)
    sys.exit(1)
if topic == "长期任务":
    Path("stage.txt").write_text("research")
    time.sleep(60)
if topic == "临时配置":
    assert os.environ["OPENAI_API_KEY"] == "temporary-openai"
    assert os.environ["TAVILY_API_KEY"] == "temporary-search"
claim = os.environ["TAVILY_API_KEY"] if topic == "错误回显" else "公共资料"
card = dict(claim=claim, text="" if topic == "缺少来源" else "原文", approved=True)
result = dict(type="fieldbrief-1", cards=[card], config=dict(internal="不外发"), **data)
Path("result.json").write_text(json.dumps(result), encoding="utf-8")
"""


class JobsTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.worker = Path(tmp.name) / "worker.py"
        self.worker.write_text(FAKE, encoding="utf-8")
        env = patch.dict(
            os.environ,
            OPENAI_API_KEY="demo-openai-secret",
            TAVILY_API_KEY="demo-tavily-secret",
            PRESALES_DB="not-sent",
        )
        env.start()
        self.addCleanup(env.stop)
        self.jobs = self.manager()

    def manager(self, **kw):
        jobs = ResearchJobs(worker=self.worker, **kw)
        self.addCleanup(jobs.close)
        return jobs

    def wait(self, jobs, key, state, owner="售前", field="status"):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            view = jobs.get(owner, key)
            if view[field] == state:
                return view
            time.sleep(0.02)
        self.fail(str(view))

    def test_consent_and_public_topic(self):
        for topic, mode, consent in [
            ("模拟主题", "客户拜访", "true"),
            ("模拟主题", "竞品比较", False),
            ("模拟主题", "其他", True),
            ("a" * 201, "客户拜访", True),
            (" ", "竞品比较", True),
            ("带有\n换行", "竞品比较", True),
        ]:
            with self.assertRaises(JobError) as error:
                self.jobs.start("售前", topic, mode, consent)
            self.assertEqual(error.exception.code, 400)

    def test_missing_dependencies_are_not_replayed(self):
        with patch.dict(os.environ, OPENAI_API_KEY="", TAVILY_API_KEY=""):
            with patch("research_jobs.importlib.util.find_spec", return_value=None):
                jobs = ResearchJobs()
                self.addCleanup(jobs.close)
                self.assertEqual(jobs.config(), {
                    "ready": False,
                    "missing": ["OPENAI_API_KEY", "TAVILY_API_KEY", "gpt-researcher"],
                })
                with self.assertRaises(JobError) as error:
                    jobs.start("售前", "客户现状", "客户拜访", True)
                self.assertEqual(error.exception.code, 503)

    def test_only_owner_can_read_or_cancel(self):
        key = self.jobs.start("售前", "模拟主题", "客户拜访", True)["id"]
        for op in [self.jobs.cancel, self.jobs.get]:
            with self.assertRaises(JobError) as error:
                op("另一用户", key)
            self.assertEqual(error.exception.code, 404)
        view = self.wait(self.jobs, key, "done")
        self.assertEqual(view["result"]["topic"], "模拟主题")
        self.assertNotIn("config", view["result"])
        self.assertFalse(view["result"]["cards"][0]["approved"])
        view["result"]["cards"].clear()
        self.assertEqual(len(self.jobs.cancel("售前", key)["result"]["cards"]), 1)

    def test_credentials_scoped_to_instance(self):
        jobs = self.manager(credentials=("temporary-openai", "temporary-search"))
        self.assertEqual(jobs.config(), {"ready": True, "missing": []})
        disabled = self.manager(credentials=("", ""))
        self.assertFalse(disabled.config()["ready"])
        key = jobs.start("售前", "临时配置", "竞品比较", True)["id"]
        self.assertNotIn("temporary-", json.dumps(self.wait(jobs, key, "done")))
        self.assertEqual(os.getenv("OPENAI_API_KEY"), "demo-openai-secret")
        self.assertEqual(os.getenv("TAVILY_API_KEY"), "demo-tavily-secret")

    def test_production_worker_shapes_sdk_output(self):
        # 运行真实子进程入口与调研适配器。仅替换 SDK 模块，避免联网。
        root = Path(__file__).resolve().parents[1]
        tmp = self.worker.parent
        for name in ("research.py", "research_jobs.py"):
            shutil.copyfile(root / name, tmp / name)
        (tmp / "gpt_researcher.py").write_text(
            """
import json

class GPTResearcher:
    def __init__(self, query, **kwargs):
        assert query.startswith("中文检索测试")
        self.visited = False

    async def conduct_research(self):
        self.visited = True

    async def write_report(self, custom_prompt):
        assert self.visited and "中文检索测试" in custom_prompt
        return json.dumps(dict(claim="检索", quote="测试原句", kind="候选事实",
                               url="https://example.org/doc#part"))

    def get_research_sources(self):
        return [dict(url="https://example.org/doc", raw_content="项目测试原句")]
""",
            encoding="utf-8",
        )
        jobs = ResearchJobs(worker=tmp / "research_jobs.py")
        self.addCleanup(jobs.close)
        key = jobs.start("售前", "中文检索测试", "竞品比较", True)["id"]
        result = self.wait(jobs, key, "done")["result"]
        self.assertEqual(result["mode"], "竞品比较")
        self.assertEqual(result["cards"][0]["text"], "项目测试原句")
        self.assertEqual(result["cards"][0]["quote"], "测试原句")
        self.assertFalse(result["cards"][0]["approved"])

    def test_failure_empty_or_unsafe_result(self):
        for title in ["模拟失败", "缺少来源", "错误回显"]:
            key = self.jobs.start("售前", title, "竞品比较", True)["id"]
            view = self.wait(self.jobs, key, "failed")
            self.assertTrue(view["error"])
            self.assertNotIn("result", view)
            self.assertNotIn("secret", json.dumps(view))

    def test_queue_capacity_cancellation_and_retry(self):
        jobs = self.manager(capacity=2)
        key = jobs.start("售前", "长期任务", "客户拜访", True)["id"]
        self.wait(jobs, key, "正在搜索公开资料并整理来源", field="stage")
        queued = jobs.start("同事", "模拟主题", "客户拜访", True)
        self.assertEqual(queued["status"], "queued")
        for owner, code in [("售前", 409), ("测试", 429)]:
            with self.assertRaises(JobError) as exc:
                jobs.start(owner, "重复提交", "客户拜访", True)
            self.assertEqual(exc.exception.code, code)
        self.assertEqual(jobs.cancel("同事", queued["id"])["status"], "cancelled")
        self.assertEqual(jobs.cancel("售前", key)["status"], "cancelled")
        new = jobs.start("售前", "再次提交", "客户拜访", True)
        self.wait(jobs, new["id"], "done")
        self.assertEqual(jobs.get("售前", key)["status"], "cancelled")

    def test_deadline_and_expiry(self):
        jobs = self.manager(timeout=0.15, retention=0.3)
        key = jobs.start("售前", "长期任务", "客户拜访", True)["id"]
        self.assertIn("超时", self.wait(jobs, key, "failed")["error"])
        time.sleep(0.35)
        with self.assertRaises(JobError) as exc:
            jobs.get("售前", key)
        self.assertEqual(exc.exception.code, 404)

    def test_shutdown_stops_worker_and_rejects_new_jobs(self):
        key = self.jobs.start("售前", "长期任务", "客户拜访", True)["id"]
        self.wait(self.jobs, key, "正在搜索公开资料并整理来源", field="stage")
        self.jobs.close()
        self.assertEqual(self.jobs.get("售前", key)["status"], "cancelled")
        with self.assertRaises(JobError) as error:
            self.jobs.start("售前", "模拟主题", "客户拜访", True)
        self.assertEqual(error.exception.code, 503)
