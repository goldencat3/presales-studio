"""回环 HTTP 实测，所有账号和临时数据库只在测试期存在。"""

import http.client
import json
import secrets
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import server


class TeamTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.path = Path(tmp.name) / "snapshot.db"
        app = server.make_server(cls.path)
        cls.port = app.server_port
        runner = threading.Thread(target=app.serve_forever, daemon=True)
        runner.start()
        cls.addClassCleanup(app.server_close)
        cls.addClassCleanup(runner.join)
        cls.addClassCleanup(app.shutdown)
        cls.password = secrets.token_urlsafe(19)
        for name, role in [("组长", "admin"), ("小林", "member"), ("访客", "viewer")]:
            server.put_user(cls.path, name, cls.password, role)

    def call(self, path, method="GET", cookie="", body=None, **headers):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        payload = server.encode(body) if body is not None else None
        try:
            conn.request(
                method,
                path,
                payload,
                {"Cookie": cookie, "Content-Type": "application/json", **headers},
            )
            res = conn.getresponse()
            content = res.read()
            if res.headers.get_content_type() == "application/json":
                content = json.loads(content)
            return res.status, content, res.headers
        finally:
            conn.close()

    def login(self, name):
        status, body, headers = self.call(
            "/api/login", "POST", body={"name": name, "password": self.password}
        )
        self.assertEqual(status, 200, body)
        self.assertEqual(body["user"]["name"], name)
        cookie = headers["Set-Cookie"]
        self.assertIn("SameSite=Strict", cookie)
        self.assertIn("HttpOnly", cookie)
        return cookie.split(";")[0]

    def test_no_login_and_user_list(self):
        self.assertEqual(self.call("/api/me")[1], {"user": None})
        self.assertEqual(
            self.call("/api/login", "POST", body={"name": "访客", "password": ""})[0],
            401,
        )
        for endpoint in ["workspace", "users", "audit", "history", "history/1"]:
            self.assertEqual(self.call("/api/" + endpoint)[0], 401)
        cookie = self.login("访客")
        users = self.call("/api/users", cookie=cookie)[1]["items"]
        self.assertIn({"name": "小林", "role": "member"}, users)
        self.assertTrue(all(set(u) == {"name", "role"} for u in users))

    def test_authenticated_viewer_reads_only(self):
        cookie = self.login("访客")
        self.assertEqual(self.call("/api/workspace", cookie=cookie)[0], 200)
        self.assertEqual(self.call("/api/history", cookie=cookie)[0], 200)
        self.assertEqual(self.call("/api/audit", cookie=cookie)[0], 403)
        self.assertEqual(
            self.call(
                "/api/workspace", "PUT", cookie, {"data": {}}, **{"If-Match": "0"}
            )[0],
            403,
        )

    def test_atomic_conflict_persist_restore_and_audit(self):
        owner, member = self.login("组长"), self.login("小林")
        workspace = "/api/workspace"
        self.assertEqual(
            self.call(workspace, cookie=owner)[1], {"data": None, "version": 0}
        )
        save = {"data": {"客户": "海岬演练"}, "note": "会议纪要"}
        self.assertEqual(self.call(workspace, "PUT", owner, save)[0], 428)
        status, _, headers = self.call(
            workspace, "PUT", owner, save, **{"If-Match": '"0"'}
        )
        self.assertEqual(status, 200)
        self.assertEqual(headers["ETag"], '"1"')
        # 两个不同会话，同时拿着同一个旧版提交，恰好一方能写入。
        barrier = threading.Barrier(2)

        def submit(cookie):
            barrier.wait(timeout=5)
            return self.call(
                workspace,
                "PUT",
                cookie,
                {"data": {"待办": "跟进"}},
                **{"If-Match": "1"},
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(submit, [owner, member]))
        self.assertEqual(sorted(r[0] for r in responses), [200, 409])
        self.assertTrue(all(r[1]["version"] == 2 for r in responses))
        versions = self.call("/api/history", cookie=owner)[1]["items"]
        self.assertEqual(versions[1]["note"], "会议纪要")
        self.assertEqual(versions[1]["name"], "组长")
        self.assertEqual(self.call("/api/history/10", cookie=member)[0], 404)
        old = self.call("/api/history/1", cookie=member)[1]
        self.assertEqual(old["data"], save["data"])
        self.assertEqual(
            self.call(
                workspace,
                "PUT",
                member,
                {"data": old["data"], "note": "恢复版本 1"},
                **{"If-Match": "2"},
            )[1]["version"],
            3,
        )
        with server.database(self.path) as db:
            self.assertEqual(
                server.read_snapshot(db), {"version": 3, "data": save["data"]}
            )
        history = self.call("/api/audit", cookie=owner)[1]["items"]
        self.assertEqual(history[0]["name"], "小林")
        self.assertEqual(history[0]["version"], 3)
        self.assertEqual(self.call("/api/audit", cookie=member)[0], 403)

    def test_session_revocation(self):
        name = "临时用户"
        server.put_user(self.path, name, self.password, "member")
        cookie = self.login(name)
        self.assertEqual(self.call("/api/logout", "POST", cookie, {})[0], 200)
        self.assertEqual(self.call("/api/me", cookie=cookie)[1]["user"], None)
        cookie = self.login(name)
        server.put_user(self.path, name, self.password, "viewer")
        self.assertEqual(self.call("/api/workspace", cookie=cookie)[0], 401)
        cookie = self.login(name)
        server.disable(self.path, name)
        self.assertEqual(self.call("/api/workspace", cookie=cookie)[0], 401)
        self.assertEqual(
            self.call(
                "/api/login", "POST", body={"name": name, "password": self.password}
            )[0],
            401,
        )

    def test_origin_and_content_restrictions(self):
        self.assertEqual(self.call("/")[0], 200)
        for path in [
            "/server.py",
            "/.git/config",
            "/examples/data.json",
            "/.env",
            "/tests/test_server.py",
        ]:
            self.assertEqual(self.call(path)[0], 404)
        self.assertEqual(
            self.call("/api/login", "POST", body={}, Origin="https://example.org")[0],
            403,
        )
        self.assertEqual(self.call("/api/me", Host="example.org")[0], 403)
        self.assertEqual(
            self.call("/api/login", "POST", body={}, **{"Content-Type": "text/plain"})[
                0
            ],
            415,
        )
        self.assertEqual(
            self.call(
                "/api/login",
                "POST",
                body={},
                **{"Content-Length": str(server.MAX_BODY + 1)},
            )[0],
            413,
        )
        self.assertEqual(self.call("/api/login", "POST", body=[])[0], 400)
        with self.assertRaises(ValueError):
            server.init_db(server.ROOT / "example.db")
        with self.assertRaises(ValueError):
            server.make_server(self.path, origin="http://example.org")
