"""在回环地址验证 API。所有外部传输都由模拟 HTTPS 客户端接管。"""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import http.client
import json
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
from threading import Event, Thread
import unittest
from unittest.mock import patch

import model_gateway as gateway
import server


API = "/api/model"
KEY = "fake-" + secrets.token_hex(24)
CONFIG = {"provider": "openai", "model": "gpt-5.4-mini", "key": KEY}
REQUEST = {"task": "poc", "text": "演练项目本次仅验证响应时间。", "consent": True}


class ModelApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.db = Path(tmp.name) / "test.db"
        cls.team = server.make_server(cls.db)
        services = [cls.team]
        if hasattr(server, "make_personal_server"):
            cls.personal = server.make_personal_server(0)
            services.append(cls.personal)
        for app in services:
            thread = Thread(target=app.serve_forever, args=(0.05,), daemon=True)
            thread.start()
            cls.addClassCleanup(app.server_close)
            cls.addClassCleanup(thread.join)
            cls.addClassCleanup(app.shutdown)
        cls.password = secrets.token_urlsafe(24)
        for role in ("member", "viewer"):
            server.put_user(cls.db, role, cls.password, role)

    def setUp(self):
        self.connect = self.enterContext(patch("http.client.HTTPSConnection"))
        self.remote = self.connect.return_value
        self.response = self.remote.getresponse.return_value
        self.reply("分析建议")

    def reply(self, answer):
        self.response.status = 200
        self.response.read.return_value = server.encode(
            {"choices": [{"message": {"content": answer}, "finish_reason": "stop"}]}
        )

    def call(self, path="", body=None, auth=None, app=None, method=None):
        app = app or self.team
        with closing(http.client.HTTPConnection("127.0.0.1", app.server_port, timeout=6)) as conn:
            conn.request(
                method or ("GET" if body is None else "POST"),
                path if path.startswith("/api/") else API + path,
                body=server.encode(body) if body is not None else None,
                headers={"Content-Type": "application/json", **(auth or {})},
            )
            response = conn.getresponse()
            data = response.read().decode()
            self.assertNotIn(KEY, data)
            if response.status >= 400:
                self.assertNotIn(REQUEST["text"], data)
            return response.status, json.loads(data), response.headers

    def login(self, role="member"):
        status, _, headers = self.call("/api/login", {"name": role, "password": self.password})
        self.assertEqual(status, 200)
        return {"Cookie": headers["Set-Cookie"].split(";")[0]}

    def test_login_role_origin_and_host(self):
        for auth, code in [
            ({}, 401), (self.login("viewer"), 403),
            ({"Origin": "https://example.invalid"}, 403),
            ({"Host": "invalid.example"}, 403),
            ({"Sec-Fetch-Site": "cross-site"}, 403),
        ]:
            self.assertEqual(self.call(auth=auth)[0], code)
            self.assertEqual(self.call("/config", CONFIG, auth)[0], code)
            self.assertEqual(self.call("/generate", REQUEST, auth)[0], code)
        self.connect.assert_not_called()

    def test_session_isolation_clear_and_logout(self):
        first = self.login()
        other = self.login()
        status, data, headers = self.call("/config", CONFIG, first)
        self.assertEqual(status, 200)
        self.assertTrue(data["configId"])
        request = {**REQUEST, "configId": data["configId"]}
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertTrue(0 < data["expiresIn"] <= gateway.TTL)
        self.assertFalse(self.call(auth=other)[1]["configured"])
        self.assertEqual(self.call("/generate", request, other)[0], 409)
        self.assertTrue(self.call(auth=first)[1]["configured"])
        self.assertFalse(self.call("/clear", {}, first)[1]["configured"])
        self.assertEqual(self.call("/generate", request, first)[0], 409)
        self.assertEqual(self.call("/config", CONFIG, first)[0], 200)
        self.assertEqual(self.call("/api/logout", {}, first)[0], 200)
        self.assertEqual(self.call(auth=first)[0], 401)
        self.assertFalse(self.call(auth=self.login())[1]["configured"])
        self.assertNotIn(KEY.encode(), self.db.read_bytes())
        self.connect.assert_not_called()

    def test_config_id_required_for_test_and_generate(self):
        auth = self.login()
        routes = (("/test", {"consent": True}), ("/generate", REQUEST))
        for path, body in routes:
            self.assertEqual(self.call(path, body, auth)[0], 409)
        config_id = self.call("/config", CONFIG, auth)[1]["configId"]
        for path, body in routes:
            self.assertEqual(self.call(path, body, auth)[0], 409)
            for invalid in ("", None, [config_id], "unknown"):
                with self.subTest(path=path, invalid=invalid):
                    self.assertEqual(self.call(path, {**body, "configId": invalid}, auth)[0], 409)
        self.connect.assert_not_called()

    def test_wrong_config_preview_and_expiration(self):
        auth = self.login()
        old = self.call("/config", CONFIG, auth)[1]["configId"]
        new = self.call("/config", CONFIG, auth)[1]["configId"]
        self.assertNotEqual(old, new)
        self.assertEqual(self.call("/generate", {**REQUEST, "configId": old}, auth)[0], 409)
        self.assertEqual(self.call("/test", {"configId": old, "consent": True}, auth)[0], 409)
        self.assertEqual(self.call(auth=auth)[1]["configId"], new)
        with patch.object(gateway, "TTL", -1):
            expired = self.call("/config", CONFIG, auth)[1]["configId"]
        self.assertFalse(self.call(auth=auth)[1]["configured"])
        self.assertEqual(self.call("/generate", {**REQUEST, "configId": expired}, auth)[0], 409)
        self.assertEqual(self.call("/test", {"consent": True, "configId": expired}, auth)[0], 409)
        self.connect.assert_not_called()

    def test_input_limits_and_positive_consent(self):
        auth = self.login()
        for patch_data in [
            {"provider": []}, {"base": "https://test.invalid"}, {"provider": "https://test.invalid"},
            {"model": "invalid value"}, {"model": KEY}, {"key": "oops\ninvalid"},
        ]:
            self.assertEqual(self.call("/config", {**CONFIG, **patch_data}, auth)[0], 400)
        config_id = self.call("/config", CONFIG, auth)[1]["configId"]
        request = {**REQUEST, "configId": config_id}
        for patch_data in [
            {"consent": 1}, {"consent": False}, {"task": "test"}, {"task": []},
            {"text": []}, {"text": "  "}, {"text": KEY}, {"docs": []},
        ]:
            self.assertEqual(self.call("/generate", {**request, **patch_data}, auth)[0], 400)
        huge = {**request, "text": "字" * (gateway.MAX_TEXT + 1)}
        self.assertEqual(self.call("/generate", huge, auth)[0], 413)
        self.assertEqual(self.call("/test", request, auth)[0], 400)
        self.assertEqual(self.call("/test", {"configId": config_id}, auth)[0], 400)
        self.assertEqual(self.call("/other", {}, auth)[0], 404)
        self.assertEqual(self.call("/config", CONFIG, auth, method="PUT")[0], 405)
        self.connect.assert_not_called()

    def test_test_call_has_no_project_context(self):
        auth = self.login()
        config = self.call("/config", CONFIG, auth)[1]
        response = self.call("/test", {"consent": True, "configId": config["configId"]}, auth)
        self.assertIn("连接成功", response[1]["text"])
        self.assertNotIn("分析建议", response[1]["text"])
        args, kwargs = self.remote.request.call_args
        self.assertEqual(args, ("POST", "/v1/chat/completions"))
        self.assertNotIn(REQUEST["text"], kwargs["body"].decode())
        self.assertNotIn(KEY, kwargs["body"].decode())
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer " + KEY)
        self.assertLessEqual(self.connect.call_args.kwargs["timeout"], 30)

    def test_generation_per_provider_no_implicit_project_data(self):
        auth = self.login()
        providers = self.call(auth=auth)[1]["providers"]
        endpoints = {
            "openai": ("api.openai.com", "/v1/chat/completions"),
            "deepseek": ("api.deepseek.com", "/chat/completions"),
            "dashscope": ("dashscope.aliyuncs.com", "/compatible-mode/v1/chat/completions"),
            "siliconflow": ("api.siliconflow.cn", "/v1/chat/completions"),
        }
        for p in providers:
            if p["id"] == "custom":
                continue
            host, path = endpoints[p["id"]]
            config_id = self.call("/config", dict(provider=p["id"], model=p["model"], key=KEY), auth)[1]["configId"]
            for task in ("selection", "research", "poc", "catalog", "design"):
                response = self.call("/generate", {**REQUEST, "configId": config_id, "task": task}, auth)
                self.assertEqual(response[1], {"text": "分析建议"})
                self.assertEqual(self.connect.call_args.args[0], host)
                args, kwargs = self.remote.request.call_args
                self.assertEqual(args, ("POST", path))
                self.assertNotIn(KEY, kwargs["body"].decode())
                request = json.loads(kwargs["body"])
                self.assertEqual(request["model"], p["model"])
                self.assertEqual(request["messages"], [
                    {"role": "system", "content": gateway.RULE + gateway.PROMPTS[task]},
                    {"role": "user", "content": REQUEST["text"]},
                ])
                self.assertNotIn("tools", request)
        self.assertIsNone(self.call("/api/workspace", auth=auth)[1]["data"])

    def test_interview_checks_quote_numbers_units_and_shape(self):
        auth = self.login()
        config_id = self.call("/config", CONFIG, auth)[1]["configId"]
        quote = "必须在 3 秒内返回。"
        body = {**REQUEST, "configId": config_id, "task": "interview", "text": quote + "响应情况需留档。"}
        row = dict(
            quote=quote, question="响应时间要求？", standard="3 秒内返回",
            method="保留明细。", priority="必须", followup="如何确定请求范围？",
        )
        for invalid in (
            {"quote": "伪造原文"}, {"standard": "3 毫秒内返回"}, {"method": "采集 200 条"},
            {"priority": "已确认"}, {"state": "已确认"},
        ):
            self.reply(json.dumps({"rows": [{**row, **invalid}]}))
            self.assertEqual(self.call("/generate", body, auth)[0], 502)
        self.reply(json.dumps({"rows": [row]}))
        result = self.call("/generate", body, auth)
        self.assertEqual(json.loads(result[1]["text"]), {"rows": [row]})

    def test_unexpected_upstream_data_remains_private_and_no_redirect(self):
        auth = self.login()
        config_id = self.call("/config", CONFIG, auth)[1]["configId"]
        request = {**REQUEST, "configId": config_id}
        self.response.status = 307
        self.assertEqual(self.call("/generate", request, auth)[0], 502)
        self.remote.request.assert_called_once()
        self.response.read.assert_not_called()
        self.reply(KEY)
        self.assertEqual(self.call("/generate", request, auth)[0], 502)
        self.response.read.side_effect = TimeoutError(KEY)
        self.assertEqual(self.call("/generate", request, auth)[0], 504)
        self.response.read.side_effect = ValueError(REQUEST["text"])
        self.assertEqual(self.call("/generate", request, auth)[0], 502)
        self.response.read.side_effect = None
        self.reply("现在可用")
        self.assertEqual(self.call("/generate", request, auth)[0], 200)

    def test_inflight_clear_discards_answer_and_no_db_lock(self):
        auth = self.login()
        config_id = self.call("/config", CONFIG, auth)[1]["configId"]
        request = {**REQUEST, "configId": config_id}
        started, release = Event(), Event()

        def wait(*args):
            started.set()
            release.wait(5)
            return "应丢弃的回答"

        with patch("model_gateway._chat", side_effect=wait), ThreadPoolExecutor() as pool:
            result = pool.submit(self.call, "/generate", request, auth)
            try:
                self.assertTrue(started.wait(2))
                self.assertIn("Cookie", self.login())
                self.assertEqual(self.call("/generate", request, auth)[0], 429)
                self.assertEqual(self.call("/clear", {}, auth)[0], 200)
            finally:
                release.set()
            self.assertEqual(result.result()[0], 409)

    def test_custom_provider_https_and_server_side_only(self):
        with patch.dict("os.environ", {
            "PRESALES_MODEL_BASE_URL": "https://company.example:8443/compatible/v1/",
            "PRESALES_MODEL_NAME": "org/model",
        }):
            g = gateway.ModelGateway()
        config = {**CONFIG, "provider": "custom", "model": "org/model"}
        config_id = g.handle(b"1", "POST", API + "/config", config)["configId"]
        g.handle(b"1", "POST", API + "/generate", {**REQUEST, "configId": config_id})
        self.assertEqual(self.connect.call_args.args[0], "company.example:8443")
        self.assertEqual(self.remote.request.call_args.args[1], "/compatible/v1/chat/completions")
        for invalid in ("http://host.invalid", "https://user:password@host", "https://host/v1?key=secret"):
            with patch.dict("os.environ", {"PRESALES_MODEL_BASE_URL": invalid}):
                with self.assertRaises(ValueError):
                    gateway.ModelGateway()

    def test_personal_mode_token_and_distinct_browser_sessions(self):
        app = self.personal
        auth = {"X-Research-Session": app.token}
        self.assertEqual(self.call(app=app)[0], 403)
        self.assertEqual(self.call("/config", CONFIG, app=app)[0], 403)
        status, data, headers = self.call("/config", CONFIG, auth, app)
        request = {**REQUEST, "configId": data["configId"]}
        self.assertEqual(status, 200)
        self.assertIn("HttpOnly", headers["Set-Cookie"])
        self.assertIn("SameSite=Strict", headers["Set-Cookie"])
        first = {**auth, "Cookie": headers["Set-Cookie"].split(";")[0]}
        self.assertTrue(self.call(auth=first, app=app)[1]["configured"])
        self.assertFalse(self.call(auth=auth, app=app)[1]["configured"])
        self.assertEqual(self.call("/generate", request, auth, app)[0], 409)
        self.assertEqual(self.call("/generate", request, first, app)[0], 200)
        self.assertEqual(self.call("/clear", {}, first, app)[0], 200)
        self.assertFalse(self.call(auth=first, app=app)[1]["configured"])
