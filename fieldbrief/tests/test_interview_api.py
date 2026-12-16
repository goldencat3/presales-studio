"""使用模拟模型与临时账号校验本机访谈接口，不访问外网。"""

import http.client
import json
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

import server
from research_jobs import ResearchJobs


API = "/api/interview"
TEXT = "演练客户希望明确培训对象。"
REQUEST = {"text": TEXT, "consent": True}
KEY = "fake-abcdefgh"
AUDIO = b"RIFF\x00\x00\x00\x00WAVE" + bytes(80)
RECORD = {
    "Content-Type": "application/octet-stream",
    "X-Interview-Consent": "true",
    "X-Interview-Format": "wav",
}


class InterviewApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        db = Path(tmp.name) / "temp.db"
        cls.personal = server.make_personal_server(0, jobs=ResearchJobs(credentials=("", "")))
        cls.team = server.make_server(db, jobs=ResearchJobs(credentials=(KEY, "")))
        cls.auth = {"X-Research-Session": cls.personal.token}
        for app in (cls.personal, cls.team):
            thread = threading.Thread(target=app.serve_forever, args=(0.05,), daemon=True)
            thread.start()
            cls.addClassCleanup(app.server_close)
            cls.addClassCleanup(thread.join)
            cls.addClassCleanup(app.shutdown)
        cls.password = secrets.token_urlsafe(24)
        for role in ("member", "viewer"):
            server.put_user(db, role, cls.password, role)

    def setUp(self):
        self.analyze = self.enterContext(patch("interview_ai.analyze", return_value=[]))
        self.transcribe = self.enterContext(patch("interview_ai.transcribe", return_value=TEXT))

    def call(self, app, route=API, data=None, headers=None, method=None):
        conn = http.client.HTTPConnection("127.0.0.1", app.server_port, timeout=4)
        try:
            body = server.encode(data) if isinstance(data, dict) else data
            conn.request(
                method or ("POST" if data is not None else "GET"), route, body,
                {"Content-Type": "application/json", **(headers or {})},
            )
            response = conn.getresponse()
            raw = response.read().decode()
            self.assertNotIn(KEY, raw)
            if response.status != 200:
                self.assertNotIn(TEXT, raw)
            return response.status, json.loads(raw), response.headers
        finally:
            conn.close()

    def login(self, role):
        status, _, headers = self.call(
            self.team, "/api/login", {"name": role, "password": self.password}
        )
        self.assertEqual(status, 200)
        return {"Cookie": headers["Set-Cookie"].split(";")[0]}

    def test_temporary_key_not_persisted_or_exposed(self):
        auth = self.auth
        config = self.call(self.personal, headers=auth)[1]
        self.assertEqual(config, {"ready": False, "personal": True})
        self.assertEqual(self.call(self.personal, API + "/analyze", REQUEST, auth)[0], 400)
        once = {**auth, "Authorization": "Bearer " + KEY}
        self.assertEqual(self.call(self.personal, API + "/analyze", REQUEST, once)[1], {"rows": []})
        self.analyze.assert_called_once_with(TEXT, KEY)
        self.assertEqual(self.call(self.personal, headers=auth)[1], config)
        self.assertEqual(self.call(self.personal, API + "/analyze", REQUEST, auth)[0], 400)

    def test_checks_login_session_origin_and_role(self):
        for app, auth, code in [
            (self.personal, {}, 403),
            (self.personal, {**self.auth, "Origin": "https://example.org"}, 403),
            (self.team, {}, 401),
            (self.team, self.login("viewer"), 403),
        ]:
            self.assertEqual(self.call(app, headers=auth)[0], code)
            self.assertEqual(self.call(app, API + "/analyze", REQUEST, auth)[0], code)
            self.assertEqual(self.call(app, API + "/transcribe", AUDIO, {**auth, **RECORD})[0], code)
        self.analyze.assert_not_called()
        self.transcribe.assert_not_called()

    def test_server_key_without_search_service_and_no_workspace_mutation(self):
        auth = self.login("member")
        self.assertEqual(self.call(self.team, headers=auth)[1], {"ready": True, "personal": False})
        audio = self.call(self.team, API + "/transcribe", AUDIO, {**auth, **RECORD})
        self.assertEqual(audio[1], {"text": TEXT})
        self.transcribe.assert_called_once_with(AUDIO, "wav", KEY)
        wrong = {**auth, "Authorization": "Bearer " + KEY}
        self.assertEqual(self.call(self.team, API + "/analyze", REQUEST, wrong)[0], 403)
        self.assertEqual(self.call(self.team, API + "/analyze", REQUEST, auth)[0], 200)
        self.analyze.assert_called_once_with(TEXT, KEY)
        self.assertEqual(self.call(self.team, "/api/workspace", headers=auth)[1]["data"], None)

    def test_refuse_extra_fields_missing_consent_and_oversized_inputs(self):
        auth = {**self.auth, "Authorization": "Bearer " + KEY}
        for body in ({"text": TEXT}, {**REQUEST, "consent": 1}, {**REQUEST, "docs": []}):
            self.assertEqual(self.call(self.personal, API + "/analyze", body, auth)[0], 400)
        body = {**REQUEST, "text": "字" * 50001}
        self.assertEqual(self.call(self.personal, API + "/analyze", body, auth)[0], 413)
        for headers, code in [
            ({"X-Interview-Consent": "false"}, 400),
            ({"X-Interview-Format": "mp3"}, 415),
            ({"Content-Type": "text/plain"}, 415),
            ({"Content-Length": str(server.MAX_AUDIO + 1)}, 413),
        ]:
            status, _, _ = self.call(
                self.personal, API + "/transcribe", AUDIO, {**auth, **RECORD, **headers}
            )
            self.assertEqual(status, code)
        self.transcribe.assert_not_called()
        self.analyze.assert_not_called()

    def test_unexpected_failure_hides_details_and_releases_slot(self):
        auth = {**self.auth, "Authorization": "Bearer " + KEY}
        self.analyze.side_effect = ValueError(TEXT + KEY)
        self.assertEqual(self.call(self.personal, API + "/analyze", REQUEST, auth)[0], 502)
        self.analyze.side_effect = None
        self.assertEqual(self.call(self.personal, API + "/analyze", REQUEST, auth)[0], 200)

    def test_model_wait_does_not_block_other_database_writes(self):
        started, release = threading.Event(), threading.Event()
        auth = self.login("member")

        def wait(*args):
            started.set()
            release.wait(6)
            return []

        self.analyze.side_effect = wait
        thread = threading.Thread(
            target=self.call, args=(self.team, API + "/analyze", REQUEST, auth), daemon=True
        )
        thread.start()
        try:
            self.assertTrue(started.wait(2))
            self.assertEqual(self.call(self.team, API + "/analyze", REQUEST, auth)[0], 429)
            self.assertEqual(self.call(self.team, headers=auth)[0], 200)
            # 登录写入会话和审计日志，不应等待访谈完成。
            self.assertIn("Cookie", self.login("viewer"))
        finally:
            release.set()
            thread.join()
