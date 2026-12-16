"""同源调研接口。个人版只绑定本机，团队版沿用原有登录和角色。"""

import re
import secrets
import threading
from http.server import ThreadingHTTPServer
import interview_ai
from research_jobs import JobError, ResearchJobs


def audio_matches(data, ext):
    """上传前拦截明显不符的容器格式，不在服务端解码或写盘。"""
    if ext == "wav":
        return data.startswith((b"RIFF", b"RF64")) and data[8:12] == b"WAVE"
    if ext == "mp3":
        return data.startswith(b"ID3") or (
            len(data) > 2 and data[0] == 255 and data[1] & 224 == 224
        )
    if ext in ("m4a", "mp4"):
        return data[4:8] == b"ftyp"
    return ext == "webm" and data.startswith(b"\x1aE\xdf\xa3")


class ResearchServer(ThreadingHTTPServer):
    def __init__(self, port, handler, *, personal=False, jobs=None):
        super().__init__(("127.0.0.1", port), handler)
        self.jobs = jobs or ResearchJobs()
        self.token = secrets.token_urlsafe(32) if personal else ""
        self.origin = None
        self.lock = threading.Lock()
        self.temporary = False
        self.interviews = set()

    def server_close(self):
        super().server_close()
        if hasattr(self, "jobs"):
            self.jobs.close()

    def interview_config(self):
        with self.lock:
            ready = bool(self.jobs._keys()["OPENAI_API_KEY"])
        return {"personal": bool(self.token), "ready": ready}

    def interview(self, owner, action, data, authorization):
        if data.get("consent") is not True:
            raise JobError(400, "请先确认本次发送已获授权并知悉可能的费用。")
        if action == "analyze":
            text = data.get("text")
            if set(data) != {"text", "consent"} or not isinstance(text, str) or not text.strip():
                raise JobError(400, "仅接受待分析的纪要正文和本次授权。")
            if len(text) > interview_ai.MAX_TEXT:
                raise JobError(413, "纪要超过 5 万字符，请分段处理。")
        elif action == "transcribe":
            if not audio_matches(data["audio"], data["ext"]):
                raise JobError(415, "文件与录音格式不匹配，请检查文件并重新选择。")
        else:
            raise JobError(404, "未找到该访谈接口。")

        with self.lock:
            key = self.jobs._keys()["OPENAI_API_KEY"]
            if authorization:
                if not self.token or key:
                    raise JobError(403, "本次服务已配置或不允许传入临时密钥。")
                match = re.fullmatch(r"Bearer ([!-~]{8,512})", authorization)
                if not match:
                    raise JobError(400, "请检查本次使用的 OpenAI 密钥格式。")
                key = match.group(1)
            if not key:
                raise JobError(400, "请先配置 OpenAI 密钥。")
            if owner in self.interviews or len(self.interviews) >= 4:
                raise JobError(429, "有访谈正在处理，请等待完成后再试。")
            self.interviews.add(owner)
        # 不带数据库事务或调研队列锁等待外部服务。单次凭据仅存在于当前请求。
        try:
            if action == "analyze":
                return {"rows": interview_ai.analyze(text, key)}
            return {"text": interview_ai.transcribe(data["audio"], data["ext"], key)}
        except interview_ai.InterviewError as exc:
            raise JobError(502, str(exc)) from None
        except Exception:
            raise JobError(502, "访谈处理失败，请检查服务配置。") from None
        finally:
            with self.lock:
                self.interviews.discard(owner)

    def research(self, method, route, body, user):
        if user["role"] == "viewer":
            raise JobError(403, "只读账号不能发起或读取调研任务。")
        owner = user["name"]
        with self.lock:
            if method == "GET" and route == "/api/research":
                return {**self.jobs.config(), "personal": bool(self.token), "temporary": self.temporary}
            if method == "POST" and route == "/api/research/clear" and self.token:
                if not self.temporary or body.get("confirm") is not True:
                    raise JobError(400, "请先确认清除当前临时配置。")
                self.jobs.close()
                self.jobs = ResearchJobs()
                self.temporary = False
                return {"cleared": True}
            if method == "POST" and route == "/api/research/credentials" and self.token:
                if self.jobs.config()["ready"]:
                    raise JobError(409, "本次服务已配置。更换密钥请先关闭并重新启动。")
                keys = (body.get("openai"), body.get("tavily"))
                if not all(isinstance(k, str) and re.fullmatch(r"[!-~]{8,512}", k) for k in keys):
                    raise JobError(400, "请填写两项有效密钥，检查是否含空格。")
                self.jobs.close()
                self.jobs = ResearchJobs(credentials=keys)
                self.temporary = True
                return {**self.jobs.config(), "personal": True}
            if method == "POST" and route == "/api/research":
                if set(body) != {"topic", "mode", "consent"}:
                    raise JobError(400, "调研仅接受主题、调研类型和本次授权。")
                return self.jobs.start(owner, body["topic"], body["mode"], body["consent"])
            match = re.fullmatch(r"/api/research/([A-Za-z0-9_-]{8,80})(/cancel)?", route)
            if match:
                task, cancel = match.groups()
                if method == "GET" and not cancel:
                    return self.jobs.get(owner, task)
                if method == "POST" and cancel:
                    return self.jobs.cancel(owner, task)
        raise JobError(404, "未找到该调研接口。")
