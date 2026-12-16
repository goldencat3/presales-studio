"""本机 HTTP 调研接口回归。临时站点、账号和模拟子进程，不使用外部服务。"""

import http.client
import json
from pathlib import Path
import re
import secrets
import tempfile
import threading
import time
import unittest

import server
from research_jobs import ResearchJobs

API = "/api/research"
REQUEST = {"topic": "公开检索技术", "mode": "竞品比较", "consent": True}
WORKER = """
import json
from pathlib import Path
import sys
import time

args = json.loads(sys.stdin.buffer.read().decode("utf-8"))
assert set(args) == {"topic", "mode"}
if args["topic"] == "等待取消":
    time.sleep(30)
bundle = dict(type="fieldbrief-1", cards=[{"text": "模拟公开来源"}], **args)
Path("result.json").write_text(json.dumps(bundle), encoding="utf-8")
"""


class ResearchApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        worker = Path(tmp.name) / "local_stub.py"
        worker.write_text(WORKER, encoding="utf-8")

        def jobs():
            return ResearchJobs(
                worker=worker, credentials=("fake-openai-test", "fake-search-test")
            )

        db = Path(tmp.name) / "test.db"
        cls.personal = server.make_personal_server(0, jobs=jobs())
        cls.team = server.make_server(db, jobs=jobs())
        for app in (cls.personal, cls.team):
            thread = threading.Thread(
                target=app.serve_forever, args=(0.05,), daemon=True
            )
            thread.start()
            cls.addClassCleanup(app.server_close)
            cls.addClassCleanup(thread.join)
            cls.addClassCleanup(app.shutdown)
        cls.password = secrets.token_urlsafe(20)
        for name, role in (("售前", "member"), ("组长", "admin"), ("观察", "viewer")):
            server.put_user(db, name, cls.password, role)

    def call(self, app, path=API, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", app.server_port, timeout=5)
        try:
            conn.request(
                "POST" if body is not None else "GET",
                path,
                server.encode(body) if body is not None else None,
                {"Content-Type": "application/json", **(headers or {})},
            )
            res = conn.getresponse()
            content = res.read().decode("utf-8")
            self.assertNotIn("fake-openai-test", content)
            self.assertNotIn("fake-search-test", content)
            if res.headers.get_content_type() == "application/json":
                content = json.loads(content)
            return res.status, content, res.headers
        finally:
            conn.close()

    def login(self, name):
        status, _, headers = self.call(
            self.team, "/api/login", {"name": name, "password": self.password}
        )
        self.assertEqual(status, 200)
        return {"Cookie": headers["Set-Cookie"].split(";")[0]}

    def token(self):
        status, html, _ = self.call(self.personal, "/")
        self.assertEqual(status, 200)
        match = re.search(r'<body [^>]*data-research="([^"]+)"', html)
        self.assertIsNotNone(match)
        return {"X-Research-Session": match[1]}

    def test_personal_session_required(self):
        auth = self.token()
        for headers in [{}, {"X-Research-Session": "stale"}]:
            for body in [None, REQUEST]:
                self.assertEqual(self.call(self.personal, API, body, headers)[0], 403)
        status, config, _ = self.call(self.personal, headers=auth)
        self.assertEqual(status, 200)
        self.assertTrue(config["ready"] and config["personal"])
        self.assertEqual(self.call(self.personal, "/api/workspace", headers=auth)[0], 404)
        self.assertEqual(self.call(self.personal, API + "/credentials", {}, auth)[0], 409)

    def test_cross_origin_denied_even_with_session(self):
        for app, auth in [(self.personal, self.token()), (self.team, self.login("售前"))]:
            for header in [{"Origin": "https://example.org"}, {"Sec-Fetch-Site": "cross-site"}]:
                self.assertEqual(self.call(app, API, REQUEST, {**auth, **header})[0], 403)

    def test_personal_topic_only_and_no_implicit_consent(self):
        auth = self.token()
        for extra in [{"docs": []}, {"project": {}}, {"credentials": {}}, {"consent": False}]:
            status, _, _ = self.call(self.personal, API, {**REQUEST, **extra}, auth)
            self.assertEqual(status, 400)
        status, task, _ = self.call(self.personal, API, REQUEST, auth)
        self.assertEqual(status, 200, task)
        url = API + "/" + task["id"]
        self.assertEqual(self.call(self.personal, url)[0], 403)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            status, task, _ = self.call(self.personal, url, headers=auth)
            self.assertEqual(status, 200)
            if task["status"] in ("done", "failed"):
                break
            time.sleep(0.03)
        self.assertEqual(task["status"], "done", task)
        self.assertEqual(task["result"]["topic"], REQUEST["topic"])
        self.assertFalse(task["result"]["cards"][0]["approved"])

    def test_team_anonymous_and_viewer_denied(self):
        for auth, expected in [({}, 401), (self.login("观察"), 403)]:
            for target, body in [
                (API, None),
                (API, REQUEST),
                (API + "/unknown-id", None),
                (API + "/unknown-id/cancel", {}),
            ]:
                self.assertEqual(self.call(self.team, target, body, auth)[0], expected)

    def test_team_cannot_set_keys_or_submit_workspace(self):
        auth = self.login("组长")
        status, config, _ = self.call(self.team, headers=auth)
        self.assertEqual(status, 200)
        self.assertFalse(config["personal"])
        self.assertEqual(self.call(self.team, API + "/credentials", {}, auth)[0], 404)
        body = {**REQUEST, "workspace": {"client": "模拟客户"}}
        self.assertEqual(self.call(self.team, API, body, auth)[0], 400)

    def test_team_job_is_owned_by_account_not_cookie_or_role(self):
        owner = self.login("售前")
        same_user = self.login("售前")
        other = self.login("组长")
        payload = {**REQUEST, "topic": "等待取消"}
        status, task, _ = self.call(self.team, API, payload, owner)
        self.assertEqual(status, 200)
        url = API + "/" + task["id"]
        self.assertEqual(self.call(self.team, url, headers=same_user)[0], 200)
        self.assertEqual(self.call(self.team, API, payload, same_user)[0], 409)
        self.assertEqual(self.call(self.team, url, headers=other)[0], 404)
        self.assertEqual(self.call(self.team, url + "/cancel", {}, other)[0], 404)
        status, view, _ = self.call(self.team, url + "/cancel", {}, same_user)
        self.assertEqual(status, 200)
        self.assertEqual(view["status"], "cancelled")
        self.assertEqual(self.call(self.team, url, headers=owner)[1]["status"], "cancelled")
        snapshot = self.call(self.team, "/api/workspace", headers=owner)[1]
        self.assertEqual(snapshot, {"version": 0, "data": None})
