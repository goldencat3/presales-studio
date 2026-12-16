import json
import subprocess
import unittest
from unittest.mock import Mock, patch

from azure_probe import probes, query
from rag_draft import draft


class Tests(unittest.TestCase):
    def test_scope(self):
        guid = "1" * 8 + "-1111-2222-3333-" + "0" * 12
        storage = f"/subscriptions/{guid}/resourceGroups/demo/providers/Microsoft.Storage/storageAccounts/abc"
        self.assertEqual(len(probes(storage, guid)), 3)
        with self.assertRaises(ValueError):
            probes(storage + " --debug", guid)

    @patch("azure_probe.subprocess.run")
    def test_timeout(self, run):
        run.side_effect = [subprocess.TimeoutExpired("az", 1), Mock(stdout="[]")]
        self.assertEqual(
            [e["state"] for e in query("权限", [], "az")], ["超时", "完成"]
        )
        self.assertEqual(run.call_count, 2)

    def test_guard(self):
        rows = [dict(id="R01", raw="登录", docs=[dict(id="K01", text="仅成员登录")])]
        for ref, expect in [("K01", "复核范围"), ("K09", "人工接管")]:
            ask = Mock(
                side_effect=[
                    json.dumps(dict(action="lookup", id="R01")),
                    json.dumps(dict(action="finish", refs=[ref], text="复核范围")),
                ]
            )
            self.assertIn(expect, draft(rows, ask))
        self.assertIn("人工接管", draft(rows, lambda _: "无效内容"))
        rows[0]["docs"] = []
        self.assertIn(
            "人工确认", draft(rows, lambda _: '{"action":"lookup","id":"R01"}')
        )
