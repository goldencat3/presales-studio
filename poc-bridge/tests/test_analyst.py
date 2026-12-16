"""本地固定样本与模拟 HTTP 校验，测试不需要模型或密钥。"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import analyst

TEXT = "仅允许项目成员下载，审计记录需要三秒内返回。"


def packet(*texts, task="poc"):
    return {
        "type": "analyst-1",
        "task": task,
        "goal": "客户需求确认",
        "items": [{"id": f"R{i}", "text": t} for i, t in enumerate(texts or [TEXT], 1)],
    }


def candidate(**kw):
    return dict(
        {
            "id": "R1",
            "quote": "仅允许项目成员下载",
            "question": "撤权上限是多少？",
            "reason": "需核验实际权限",
            "criterion": "核对撤权耗时秒数",
        },
        **kw,
    )


class AnalystTests(unittest.TestCase):
    @patch("analyst.call_model", side_effect=AssertionError("规则模式不调用模型"))
    def test_offline(self, _):
        request = packet(TEXT, "今天需要开会。")
        output = analyst.analyze(request)
        self.assertEqual(analyst.analyze(request), output)
        self.assertEqual(output["analysis"]["stats"]["covered"], 2)
        self.assertIn("撤权", output["suggestions"][0]["question"])
        self.assertEqual(output["items"], request["items"])
        self.assertNotIn("suggestions", request)
        for row in output["suggestions"]:
            self.assertIn(
                row["quote"], request["items"][int(row["id"][1:]) - 1]["text"]
            )
            self.assertTrue(row["criterion"].startswith("待客户确认"))
        self.assertNotEqual(
            analyst.analyze(packet(task="research"))["suggestions"][0]["question"],
            output["suggestions"][0]["question"],
        )

    def test_input(self):
        for bad in [None, {}, packet(*[TEXT] * 101), packet(3), packet(task="n/a")]:
            with self.assertRaises((ValueError, TypeError)):
                analyst.analyze(bad)
        dup = packet(TEXT, TEXT)
        dup["items"][1]["id"] = "R1"
        with self.assertRaises(ValueError):
            analyst.analyze(dup)
        self.assertEqual(analyst.analyze(packet(" "))["suggestions"], [])

    @patch("analyst.call_model")
    def test_reject_unverified_and_duplicates(self, model):
        model.return_value = [
            candidate(quote="编造原话"),
            candidate(id="R2"),
            candidate(question="预算已批"),
            candidate(criterion="表现良好"),
            {},
            "无效的建议",
            candidate(extra="忽略额外字段"),
            candidate(),
        ]
        result = analyst.analyze(packet(), provider="ollama")
        self.assertEqual(result["analysis"]["stats"]["rejected"], 6)
        self.assertEqual(len(result["suggestions"]), 1)
        self.assertNotIn("extra", result["suggestions"][0])

    @patch("analyst.call_model")
    def test_partial_source_failure_and_limits(self, model):
        model.side_effect = [TimeoutError("不要记录原始错误内容"), [candidate(id="R2")]]
        out = analyst.analyze(packet(TEXT, TEXT, TEXT), provider="ollama", max_calls=2)
        self.assertEqual([s["id"] for s in out["suggestions"]], ["R2"])
        self.assertNotIn("不要记录原始错误内容", str(out))
        stats = out["analysis"]["stats"]
        self.assertEqual((stats["calls"], stats["failed"], stats["skipped"]), (2, 1, 1))

    @patch("analyst.call_model")
    def test_quote_must_be_in_this_slice(self, model):
        text = "初始信息。" * 500 + TEXT
        model.return_value = [candidate()]
        out = analyst.analyze(packet(text), provider="ollama")
        chunks = [args.args[2]["text"] for args in model.call_args_list]
        self.assertTrue(all(len(c) <= 1600 and c in text for c in chunks))
        self.assertEqual(len(out["suggestions"]), 1)
        self.assertGreater(out["analysis"]["stats"]["rejected"], 0)

    @patch.dict(os.environ, {}, clear=True)
    @patch("analyst.call_model")
    def test_privacy(self, model):
        with self.assertRaises(ValueError):
            analyst.analyze(packet(), provider="bailian", allow_cloud=True)
        with self.assertRaises(ValueError):
            analyst.analyze(packet(), provider="ollama", model="qwen:cloud")
        os.environ["DASHSCOPE_API_KEY"] = "mock-only"
        with self.assertRaises(ValueError):
            analyst.analyze(packet(), provider="bailian")
        model.assert_not_called()

    @patch("analyst.request.build_opener")
    @patch.dict(os.environ, {"DASHSCOPE_API_KEY": "mock-only"})
    def test_model_adapters(self, opener):
        source = packet()
        source["private_note"] = "never-upload"
        msg = {"content": json.dumps({"suggestions": [candidate()]})}
        for provider, payload, url in [
            ("ollama", {"message": msg}, analyst.LOCAL_URL),
            ("bailian", {"choices": [{"message": msg}]}, analyst.CLOUD_URL),
        ]:
            response = MagicMock()
            response.__enter__.return_value.read.return_value = json.dumps(
                payload
            ).encode()
            opener.return_value.open.return_value = response
            out = analyst.analyze(source, provider=provider, allow_cloud=True)
            self.assertEqual(len(out["suggestions"]), 1)
            req = opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, url)
            self.assertEqual(req.has_header("Authorization"), provider == "bailian")
            self.assertNotIn(b"never-upload", req.data)
            self.assertNotIn("mock-only", str(out))

    def test_cli_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            inp = Path(tmp) / "input.json"
            inp.write_text(json.dumps(packet()), encoding="utf-8-sig")
            cmd = [sys.executable, analyst.__file__, str(inp)]
            subprocess.run(cmd, check=True, cwd=tmp, capture_output=True)
            saved = json.loads(
                (Path(tmp) / "suggestions.json").read_text(encoding="utf-8")
            )
            self.assertEqual(saved["analysis"]["provider"], "rules")
            denied = subprocess.run(
                cmd + ["--out", str(inp)], check=False, capture_output=True, cwd=tmp
            )
            self.assertNotEqual(denied.returncode, 0)
