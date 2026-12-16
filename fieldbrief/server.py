"""单团队版本库。Python 3.12 标准库，默认仅监听本机回环地址。"""

import argparse
import getpass
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import time
import zlib
from contextlib import contextmanager
from datetime import UTC, datetime
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit

import model_gateway

from interview_ai import MAX_AUDIO
from research_api import JobError, ResearchServer

ROOT = Path(__file__).resolve().parent
APP = "fieldbrief" if (ROOT / "research.py").is_file() else "poc-bridge"
PORT = 8766 if APP == "fieldbrief" else 8765
COOKIE = APP + "-sid"
MODEL_COOKIE = APP + "-model-sid"
MAX_BODY = 6 * 1024 * 1024
ROLES = ("admin", "member", "viewer")
LIFETIME = 8 * 3600
VERSIONS = 100
AUDITS = 2000
STATIC = {
    "index.html",
    "ranking.js",
    "handoff.js",
    "legacy.html",
    "team.js",
    "model_ui.js",
    "studio.js",
    "business.js",
    "research_ui.js",
    "catalog.js",
    "solutions.js",
    "solution_ui.js",
    "interview_ui.js",
    "discovery.js",
    "library_ui.js",
    "design.js",
    "design_ui.js",
    "interview_service.js",
    "metrics.js",
    "studio.css",
    "engine.js",
    "icons.js",
    "favicon.svg",
    "ui.js",
    "style.css",
    "app.js",
    "corpus.js",
    "fileio.js",
}
TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
}
SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY, app TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  name TEXT PRIMARY KEY, role TEXT NOT NULL, salt BLOB NOT NULL, secret BLOB NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessions (
  digest BLOB PRIMARY KEY, name TEXT REFERENCES users(name), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS versions (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, note TEXT NOT NULL,
  time TEXT NOT NULL, size INTEGER NOT NULL, snapshot BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, action TEXT NOT NULL, time TEXT NOT NULL,
  version INTEGER, created INTEGER NOT NULL
);
"""


@contextmanager
def database(path, write=False):
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    finally:
        db.close()


def init_db(path):
    path = Path(path).expanduser().resolve()
    if path.is_relative_to(ROOT):
        raise ValueError("请把数据库放在仓库目录之外。")
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    # 新建时文件权限收紧到当前用户。已有库的权限由运维人员配置。
    if not path.exists():
        path.touch(mode=0o600, exist_ok=True)
    with database(path, True) as db:
        db.executescript(SCHEMA)
        db.execute("INSERT OR IGNORE INTO meta(id,app) VALUES (1,?)", (APP,))
        if db.execute("SELECT app FROM meta WHERE id=1").fetchone()[0] != APP:
            raise ValueError("此数据库属于另一个应用，请分别指定数据库路径。")
    return path


def now():
    return datetime.now(UTC).isoformat(timespec="seconds")


def audit(db, name, action, version=None):
    db.execute(
        "INSERT INTO audit(name,action,time,version,created) VALUES(?,?,?,?,?)",
        (name, action, now(), version, int(time.time())),
    )
    db.execute(
        "DELETE FROM audit WHERE id <= (SELECT MAX(id) FROM audit) - ?", (AUDITS,)
    )


def derive(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)


def valid_name(name):
    return isinstance(name, str) and re.fullmatch(r"[\w.@+-]{1,48}", name)


def put_user(path, name, password, role):
    if not valid_name(name) or role not in ROLES:
        raise ValueError(
            "请使用 1 到 48 位字母、汉字、数字、点、下划线、@、+ 或 - 作为账号。"
        )
    if not 10 <= len(password) <= 256 or not password.strip():
        raise ValueError("密码长度应为 10 到 256 位，不能全为空白。")
    salt = secrets.token_bytes(16)
    secret = derive(password, salt)
    with database(path, True) as db:
        db.execute(
            """INSERT INTO users(name,role,salt,secret) VALUES(?,?,?,?)
                    ON CONFLICT(name) DO UPDATE SET role=excluded.role,salt=excluded.salt,
                    secret=excluded.secret,active=1""",
            (name, role, salt, secret),
        )
        db.execute("DELETE FROM sessions WHERE name=?", (name,))
        audit(db, name, "本机管理员设置账号及角色 " + role)


def disable(path, name):
    with database(path, True) as db:
        if not db.execute("UPDATE users SET active=0 WHERE name=?", (name,)).rowcount:
            raise ValueError("找不到账号。")
        db.execute("DELETE FROM sessions WHERE name=?", (name,))
        audit(db, name, "本机管理员停用账号")


def encode(value):
    return json.dumps(
        value, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).encode()


class RequestError(Exception):
    def __init__(self, code, message, **details):
        self.code, self.result = code, dict(error=message, **details)


def authenticate(path, name, password):
    if not valid_name(name) or not isinstance(password, str) or len(password) > 256:
        raise RequestError(401, "账号或密码有误。")
    with database(path) as db:
        # 回环服务面向小组，兼顾每个账号和全局的短时失败次数。
        recent = db.execute(
            """SELECT COUNT(*), SUM(name=?) FROM audit
                              WHERE action='登录失败' AND created>?""",
            (name, int(time.time()) - 60),
        ).fetchone()
        if recent[0] >= 40 or (recent[1] or 0) >= 6:
            raise RequestError(429, "登录失败次数过多，请一分钟后重试。")
        row = db.execute(
            "SELECT * FROM users WHERE name=? AND active=1", (name,)
        ).fetchone()
    # 耗时的密码校验在事务外执行，避免占用写锁。
    digest = derive(password, row["salt"] if row else bytes(16))
    with database(path, True) as db:
        current = db.execute(
            "SELECT * FROM users WHERE name=? AND active=1", (name,)
        ).fetchone()
        if current and row and hmac.compare_digest(digest, current["secret"]):
            token = secrets.token_urlsafe(32)
            t = int(time.time())
            db.execute("DELETE FROM sessions WHERE expires<=?", (t,))
            db.execute(
                "INSERT INTO sessions VALUES(?,?,?)",
                (hashlib.sha256(token.encode()).digest(), name, t + LIFETIME),
            )
            audit(db, name, "登录成功")
            return {"name": name, "role": current["role"]}, token
        audit(db, name, "登录失败")
    raise RequestError(401, "账号或密码有误。")


def read_snapshot(db, version=None):
    if version is None:
        row = db.execute(
            "SELECT * FROM versions ORDER BY version DESC LIMIT 1"
        ).fetchone()
        if not row:
            return {"version": 0, "data": None}
    else:
        row = db.execute(
            "SELECT * FROM versions WHERE version=?", (version,)
        ).fetchone()
        if not row:
            raise RequestError(404, "版本不存在或已超出保留范围。")
    return {
        "version": row["version"],
        "data": json.loads(zlib.decompress(row["snapshot"])),
    }


def save_snapshot(db, user, body, expected):
    if user["role"] == "viewer":
        raise RequestError(403, "只读成员无法提交修改。")
    if not re.fullmatch(r'(?:\d{1,15}|"\d{1,15}")', expected):
        raise RequestError(428, "提交时请用 If-Match 指明当前版本。")
    version = db.execute("SELECT COALESCE(MAX(version),0) FROM versions").fetchone()[0]
    if version != int(expected.strip('"')):
        raise RequestError(
            409, "其他成员已更新，请先保存本地副本，再加载最新版本。", version=version
        )
    data = body.get("data")
    note = body.get("note", "")
    if not isinstance(data, dict) or not isinstance(note, str) or len(note) > 240:
        raise RequestError(400, "工作区需为 JSON 对象，摘要需为 240 字以内的文本。")
    encoded = encode(data)
    if len(encoded) > MAX_BODY:
        raise RequestError(413, "工作区超出大小限制。")
    version += 1
    db.execute(
        "INSERT INTO versions VALUES(?,?,?,?,?,?)",
        (
            version,
            user["name"],
            note.strip() or "更新工作区",
            now(),
            len(encoded),
            zlib.compress(encoded, 3),
        ),
    )
    db.execute("DELETE FROM versions WHERE version<=?", (version - VERSIONS,))
    audit(db, user["name"], "提交工作区", version)
    return {"version": version}


class Handler(BaseHTTPRequestHandler):
    server_version = "TeamWorkspace"
    sys_version = ""

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, format, *args):
        # 不向控制台打印用户输入、查询参数或凭据。
        pass

    def send_result(self, body, status=200, mime="application/json", cookie=None):
        data = body if isinstance(body, bytes) else encode(body)
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; connect-src 'self'; img-src 'self' data:;"
            + (" script-src 'self' 'nonce-" + self.page_nonce + "';"
               if getattr(self, "page_nonce", "") else " script-src 'self';"),
        )
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        if cookie is not None:
            if self.server.token:
                value = f"{MODEL_COOKIE}={cookie}; HttpOnly; SameSite=Strict; Path=/api/model"
            else:
                value = f"{COOKIE}={cookie}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age={LIFETIME if cookie else 0}"
            if self.server.origin:
                value += "; Secure"
            self.send_header("Set-Cookie", value)
        if status == 200 and isinstance(body, dict) and "version" in body:
            self.send_header("ETag", f'"{body["version"]}"')
        self.end_headers()
        self.wfile.write(data)

    def check_request(self):
        host = self.headers.get("Host", "")
        base = self.server.origin or ("http://" + host)
        if self.server.origin:
            valid = host == urlsplit(base).netloc
        else:
            valid = host in {
                f"127.0.0.1:{self.server.server_port}",
                f"localhost:{self.server.server_port}",
            }
        if not valid or self.headers.get("Origin", base) != base:
            raise RequestError(403, "请通过服务配置的同源地址访问。")
        if self.headers.get("Sec-Fetch-Site", "none") not in ("none", "same-origin"):
            raise RequestError(403, "拒绝跨站请求。")

    def read_body(self, limit):
        if self.headers.get("Transfer-Encoding"):
            raise RequestError(400, "此服务不接受分块请求。")
        sizes = self.headers.get_all("Content-Length", ["0"])
        if len(sizes) != 1 or not re.fullmatch(r"[0-9]{1,12}", sizes[0]):
            raise RequestError(400, "请求长度有误。")
        length = int(sizes[0])
        if length > limit:
            raise RequestError(413, f"单次请求不能超过 {limit // 1024} KiB。")
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise RequestError(400, "内容未传输完整。")
        return raw

    def json_body(self, limit=MAX_BODY):
        if self.headers.get_content_type() != "application/json":
            raise RequestError(415, "请求需要 application/json。")
        raw = self.read_body(limit)
        body = json.loads(raw.decode("utf-8")) if raw else {}
        if not isinstance(body, dict):
            raise RequestError(400, "请提交 JSON 对象。")
        # 拒绝无法跨平台往返的非有限数值或孤立代理项。
        encode(body)
        return body

    def interview(self, route, user):
        if user["role"] == "viewer":
            raise RequestError(403, "只读账号无法提交访谈材料。")
        if route == "/api/interview" and self.command == "GET":
            return self.server.interview_config(), None
        if self.command != "POST":
            raise RequestError(405, "此操作不受支持。")
        if route == "/api/interview/transcribe":
            if self.headers.get_content_type() != "application/octet-stream":
                raise RequestError(415, "请提交录音文件。")
            if self.headers.get_all("X-Interview-Consent") != ["true"]:
                raise RequestError(400, "录音转写需要单独授权。")
            data = {
                "audio": self.read_body(MAX_AUDIO),
                "ext": self.headers.get("X-Interview-Format", ""),
                "consent": True,
            }
        elif route == "/api/interview/analyze":
            data = self.json_body(640 * 1024)
        else:
            raise RequestError(404, "未找到该访谈接口。")
        return self.server.interview(
            user["name"], route.rsplit("/", 1)[-1], data, self.headers.get("Authorization", "")
        ), None

    def session_digest(self):
        cookies = SimpleCookie()
        cookies.load(self.headers.get("Cookie", ""))
        sid = cookies[COOKIE].value if COOKIE in cookies else ""
        return hashlib.sha256(sid.encode()).digest()

    @staticmethod
    def session_user(db, digest):
        row = db.execute(
            """SELECT users.name,users.role FROM users JOIN sessions USING(name)
                     WHERE sessions.digest=? AND expires>? AND active=1""",
            (digest, int(time.time())),
        ).fetchone()
        return dict(row) if row else None

    def model(self, route, digest, user):
        if not user:
            raise RequestError(401, "请登录后继续。")
        if user["role"] == "viewer":
            raise RequestError(403, "只读账号无法使用模型服务。")
        data = self.json_body(model_gateway.MAX_BODY) if self.command == "POST" else None
        return self.server.models.handle(digest, self.command, route, data)

    def api(self, route):
        method = self.command
        dbpath = getattr(self.server, "dbpath", None)
        personal = bool(self.server.token)
        if personal:
            token = self.headers.get("X-Research-Session", "")
            if not token.isascii() or not secrets.compare_digest(token, self.server.token):
                raise RequestError(403, "本机服务已重启，请刷新页面。")
            user = {"name": "local", "role": "admin"}
        if route == "/api/model" or route.startswith("/api/model/"):
            if personal:
                # 同一桌面上不同浏览器共用启动令牌，模型凭据仍用单独的会话区分。
                cookies = SimpleCookie()
                cookies.load(self.headers.get("Cookie", ""))
                item = cookies.get(MODEL_COOKIE)
                sid = item.value if item else ""
                fresh = not re.fullmatch(r"[A-Za-z0-9_-]{43}", sid)
                if fresh:
                    sid = secrets.token_urlsafe(32)
                digest = hashlib.sha256(sid.encode()).digest()
                result = self.model(route, digest, user)
                return result, sid if fresh and route == "/api/model/config" else None
            digest = self.session_digest()
            with database(dbpath) as db:
                user = self.session_user(db, digest)
            return self.model(route, digest, user), None
        if route == "/api/interview" or route.startswith("/api/interview/"):
            if not personal:
                with database(dbpath) as db:
                    user = self.session_user(db, self.session_digest())
                if not user:
                    raise RequestError(401, "请登录后继续。")
            return self.interview(route, user)
        body = self.json_body() if method != "GET" else None
        if personal:
            return self.server.research(method, route, body, user), None
        if route == "/api/login" and method == "POST":
            user, token = authenticate(dbpath, body.get("name"), body.get("password"))
            return {"user": user}, token
        digest = self.session_digest()
        with database(dbpath, method != "GET") as db:
            user = self.session_user(db, digest)
            if route == "/api/me" and method == "GET":
                return {"user": user}, None
            if route == "/api/logout" and method == "POST":
                self.server.models.clear(digest)
                if user:
                    db.execute("DELETE FROM sessions WHERE digest=?", (digest,))
                    audit(db, user["name"], "退出登录")
                return {"user": None}, ""
            if not user:
                raise RequestError(401, "请登录后继续。")
            if route.startswith("/api/research"):
                return self.server.research(method, route, body, user), None
            if route == "/api/workspace" and method == "PUT":
                return save_snapshot(
                    db, user, body, self.headers.get("If-Match", "")
                ), None
            if method != "GET":
                raise RequestError(405, "此操作不受支持。")
            if route == "/api/workspace":
                return read_snapshot(db), None
            if route == "/api/history":
                rows = db.execute(
                    "SELECT version,name,note,time,size FROM versions ORDER BY version DESC"
                )
            elif m := re.fullmatch(r"/api/history/(\d{1,15})", route):
                return read_snapshot(db, int(m.group(1))), None
            elif route == "/api/users":
                rows = db.execute(
                    "SELECT name,role FROM users WHERE active=1 ORDER BY name"
                )
            elif route == "/api/audit":
                if user["role"] != "admin":
                    raise RequestError(403, "操作日志仅管理员可见。")
                rows = db.execute(
                    "SELECT name,action,time,version FROM audit ORDER BY id DESC LIMIT 200"
                )
            else:
                raise RequestError(404, "接口不存在。")
            return {"items": [dict(r) for r in rows]}, None

    def dispatch(self):
        try:
            self.check_request()
            route = urlsplit(self.path).path
            if route.startswith("/api/"):
                body, cookie = self.api(route)
                self.send_result(body, cookie=cookie)
            else:
                filename = "index.html" if route == "/" else route[1:]
                if self.command != "GET" or filename not in STATIC:
                    raise RequestError(404, "未找到页面。")
                file = ROOT / filename
                if not file.is_file() or file.is_symlink():
                    raise RequestError(404, "未找到资源。")
                payload = file.read_bytes()
                if filename == "index.html" and self.server.token:
                    # 整合包使用已构建的离线页，单独仓库使用本项目入口。
                    suite = ROOT.parent / "demo" / "Presales-Studio-v2.html"
                    if suite.is_file() and not suite.is_symlink():
                        self.page_nonce = secrets.token_urlsafe(24)
                        payload = suite.read_bytes().replace(
                            b"<script>", b'<script nonce="' + self.page_nonce.encode() + b'">'
                        )
                    payload = payload.replace(
                        b"<body ", b'<body data-research="' + self.server.token.encode() + b'" ', 1
                    )
                elif filename == "index.html":
                    payload = payload.replace(b"<body ", b'<body data-team="true" ', 1)
                self.send_result(payload, mime=TYPES[file.suffix])
        except JobError as exc:
            self.send_result({"error": str(exc)}, exc.code)
        except model_gateway.ModelError as exc:
            self.send_result({"error": str(exc)}, exc.code)
        except RequestError as exc:
            self.send_result(exc.result, exc.code)
        except (ValueError, RecursionError, CookieError):
            self.send_result({"error": "请求格式有误。"}, 400)
        except (sqlite3.Error, zlib.error):
            self.send_result({"error": "存储暂不可用，请稍后再试。"}, 503)
        except (ConnectionError, TimeoutError):
            return

    do_GET = do_PUT = do_POST = dispatch


class Server(model_gateway.ModelServerMixin, ResearchServer):
    pass


def make_personal_server(port=8767, *, jobs=None):
    return Server(port, Handler, personal=True, jobs=jobs)


def make_server(path, port=0, origin=None, *, jobs=None):
    if origin and not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::\d{1,5})?", origin):
        raise ValueError("代理地址需为无路径 HTTPS 源，例如 https://example.org")
    dbpath = init_db(path)
    server = Server(port, Handler, jobs=jobs)
    server.dbpath = dbpath
    server.origin = origin
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--db",
        default=os.environ.get("PRESALES_DB")
        or Path.home() / ".presales" / f"{APP}.db",
        help="数据库路径，也可用 PRESALES_DB 配置",
    )
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--origin", help="可信 HTTPS 反向代理的完整源，需保留 Host 头")
    commands = parser.add_subparsers(dest="command")
    user = commands.add_parser("user", help="新建、重置或重新启用用户")
    user.add_argument("name")
    user.add_argument("--role", choices=ROLES, required=True)
    commands.add_parser("disable", help="停用用户并撤销会话").add_argument("name")
    args = parser.parse_args()
    try:
        if args.command == "user":
            if sys.stdin.isatty():
                password = getpass.getpass("设置密码（至少十位） ")
                if password != getpass.getpass("确认密码 "):
                    raise ValueError("两次输入不一致。")
            else:
                password = sys.stdin.readline().rstrip("\r\n")
            put_user(init_db(args.db), args.name, password, args.role)
            print("账号已设置，原有会话已失效。")
        elif args.command == "disable":
            disable(init_db(args.db), args.name)
            print("账号已停用，原有会话已失效。")
        else:
            with make_server(args.db, args.port, args.origin) as server:
                print(
                    APP,
                    args.origin or f"http://127.0.0.1:{server.server_port}",
                    flush=True,
                )
                server.serve_forever()
    except KeyboardInterrupt:
        return
    except (ValueError, OSError, sqlite3.Error) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
