"""按登录账号隔离的临时 GPT Researcher 任务。只有显式提交才启动联网进程。"""

import asyncio
import copy
import importlib.util
import json
import os
import secrets
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path
from tempfile import TemporaryDirectory

KEYS = ("OPENAI_API_KEY", "TAVILY_API_KEY")
STAGES = {
    "research": "正在搜索公开资料并整理来源",
    "report": "正在撰写中文调研报告",
    "package": "正在关联采集原文与候选结论",
}
ACTIVE = {"queued", "running"}
MAX_RESULT = 5 * 1024 * 1024


class JobError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _validate(topic, mode, consent):
    if consent is not True:
        raise JobError(400, "请先确认主题可公开发送，并同意本次可能产生的费用。")
    if not isinstance(topic, str) or not 2 <= len(topic.strip()) <= 200:
        raise JobError(400, "调研主题需要 2 至 200 个字符。")
    if not topic.isprintable() or mode not in ("客户拜访", "竞品比较"):
        raise JobError(400, "请输入单行公开主题，选择客户拜访或竞品比较。")
    return topic.strip()


def _stop(proc):
    # POSIX 上独立进程组包含 SDK 可能启动的子任务。
    if os.name == "posix":
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    else:
        proc.kill()
    proc.wait()


def _result(path, secret_values):
    if not path.is_file() or path.stat().st_size > MAX_RESULT:
        raise JobError(502, "未取得可用报告或结果过大，请缩小调研范围后重试。")
    result = json.loads(path.read_text(encoding="utf-8"))
    result.pop("config", None)
    if result.get("type") != "fieldbrief-1" or not isinstance(result.get("cards"), list):
        raise ValueError("无效研究包")
    data = json.dumps(result, ensure_ascii=False, allow_nan=False)
    if any(json.dumps(value, ensure_ascii=False)[1:-1] in data for value in secret_values):
        raise ValueError("结果中包含凭据")
    if not any(card.get("text", "").strip() for card in result["cards"]):
        raise JobError(502, "未采集到可复核的原文，请调整主题或检查搜索服务后重试。")
    for card in result["cards"]:
        card["approved"] = False
    return result


class ResearchJobs:
    """单进程服务内串行执行，限制并发计费。worker 仅供服务端注入受控测试脚本。"""

    def __init__(
        self, *, worker=None, timeout=480, capacity=4, retention=1800, credentials=None
    ):
        self.worker = Path(worker).resolve() if worker else None
        if credentials is not None and not (
            isinstance(credentials, tuple) and len(credentials) == 2
            and all(isinstance(v, str) and not any(c in v for c in "\r\n\x00") for v in credentials)
        ):
            raise JobError(400, "请检查两个服务密钥的格式。")
        self._credentials = credentials
        self.timeout = timeout
        self.capacity = capacity
        self.retention = retention
        self._cv = threading.Condition()
        self._jobs = {}
        self._closed = False
        self._thread = None

    def _keys(self):
        source = self._credentials or tuple(os.getenv(k, "") for k in KEYS)
        return {name: value.strip() for name, value in zip(KEYS, source)}

    def config(self):
        missing = [k for k, value in self._keys().items() if not value]
        if self.worker is None and importlib.util.find_spec("gpt_researcher") is None:
            missing.append("gpt-researcher")
        return {"ready": not missing, "missing": missing}

    def _prune(self):
        cutoff = time.monotonic() - self.retention
        finished = sorted(
            (j["end"], k) for k, j in self._jobs.items() if "end" in j
        )
        for i, (end, key) in enumerate(finished):
            if end <= cutoff or i < len(finished) - 16:
                del self._jobs[key]

    def start(self, owner, topic, mode, consent):
        topic = _validate(topic, mode, consent)
        if not isinstance(owner, str) or not owner.strip():
            raise JobError(401, "请先登录。")
        with self._cv:
            if self._closed:
                raise JobError(503, "调研服务正在关闭。")
            missing = self.config()["missing"]
            if missing:
                raise JobError(503, "服务端尚未配置 " + "、".join(missing))
            self._prune()
            active = [j for j in self._jobs.values() if j["view"]["status"] in ACTIVE]
            if any(j["owner"] == owner for j in active):
                raise JobError(409, "你已有调研任务，请等待完成或先取消原任务。")
            if len(active) >= self.capacity:
                raise JobError(429, "调研队列已满，请稍后再试。")
            key = secrets.token_urlsafe(18)
            view = dict(id=key, status="queued", stage="已排队", topic=topic, mode=mode)
            self._jobs[key] = dict(owner=owner, view=view, stop=threading.Event())
            if self._thread is None:
                self._thread = threading.Thread(target=self._run, daemon=True)
                self._thread.start()
            self._cv.notify_all()
            return view.copy()

    def _own(self, owner, key):
        self._prune()
        job = self._jobs.get(key) if isinstance(key, str) else None
        if not job or job["owner"] != owner:
            raise JobError(404, "任务不存在或结果已过期。")
        return job

    def get(self, owner, job_id):
        with self._cv:
            return copy.deepcopy(self._own(owner, job_id)["view"])

    def _finish(self, job, status, stage, **extra):
        if job["view"]["status"] in ACTIVE:
            job["view"].update(status=status, stage=stage, **extra)
            job["end"] = time.monotonic()
            self._cv.notify_all()

    def cancel(self, owner, job_id):
        with self._cv:
            job = self._own(owner, job_id)
            job["stop"].set()
            self._finish(job, "cancelled", "已取消，已发出的服务请求仍可能产生费用")
            return copy.deepcopy(job["view"])

    def close(self):
        with self._cv:
            self._closed = True
            for job in self._jobs.values():
                job["stop"].set()
                self._finish(job, "cancelled", "服务关闭，任务已取消")
            self._cv.notify_all()
        if self._thread:
            self._thread.join()
        self._credentials = None

    def _run(self):
        while True:
            with self._cv:
                if self._closed:
                    return
                self._prune()
                job = next(
                    (j for j in self._jobs.values() if j["view"]["status"] == "queued"),
                    None,
                )
                if job is None:
                    expiry = min((j["end"] for j in self._jobs.values()), default=None)
                    if expiry is None:
                        self._thread = None
                        return
                    self._cv.wait(max(0, expiry + self.retention - time.monotonic()))
                    continue
                job["view"].update(status="running", stage="正在初始化 GPT Researcher")
            try:
                result = self._execute(job)
                with self._cv:
                    self._finish(job, "done", "调研已完成，待人工复核", result=result)
            except Exception as exc:
                # SDK 异常可能包含上游请求或凭据，绝不转发原始异常。
                error = str(exc) if isinstance(exc, JobError) else (
                    "调研服务未能完成请求，请检查依赖、网络、密钥与服务额度。"
                )
                with self._cv:
                    self._finish(job, "failed", "调研失败", error=error)

    def _execute(self, job):
        with TemporaryDirectory(prefix="fieldbrief-") as tmp:
            folder = Path(tmp)
            # 不继承团队服务、其他供应商的配置或项目文件路径。
            allowed = ("PATH", "SystemRoot", "LANG", "SSL_CERT_FILE", "SSL_CERT_DIR")
            env = {k: os.environ[k] for k in allowed if k in os.environ}
            env.update(self._keys())
            env.update(HOME=tmp, USERPROFILE=tmp, TMPDIR=tmp, TMP=tmp, TEMP=tmp)
            payload = json.dumps(
                {k: job["view"][k] for k in ("topic", "mode")}, ensure_ascii=False
            ).encode("utf-8")
            if job["stop"].is_set():
                return
            deadline = time.monotonic() + self.timeout
            with subprocess.Popen(
                [sys.executable, "-B", str(self.worker or Path(__file__).resolve()), "--worker"],
                cwd=folder, env=env, start_new_session=os.name == "posix",
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            ) as proc:
                try:
                    proc.stdin.write(payload)
                    proc.stdin.close()
                    while proc.poll() is None:
                        if job["stop"].wait(0.1):
                            return
                        if time.monotonic() >= deadline:
                            raise JobError(504, "调研超时，已停止本地任务。请缩小范围后重试。")
                        try:
                            stage = (folder / "stage.txt").read_text(encoding="utf-8")
                        except FileNotFoundError:
                            continue
                        with self._cv:
                            if stage in STAGES and job["view"]["status"] == "running":
                                job["view"]["stage"] = STAGES[stage]
                finally:
                    if proc.poll() is None:
                        _stop(proc)
                if proc.returncode:
                    raise RuntimeError("调研进程未完成")
            return _result(folder / "result.json", [env[k] for k in KEYS])


def _worker():
    from research import collect

    args = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    def progress(stage):
        Path("stage.txt").write_text(stage, encoding="utf-8")

    bundle = asyncio.run(collect(args["topic"], args["mode"], False, progress))
    Path("result.json").write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__" and sys.argv[1:] == ["--worker"]:
    _worker()
