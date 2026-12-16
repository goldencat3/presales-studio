import json
import unittest
from research import canonical, shape


class Tests(unittest.TestCase):
    def test_missing(self):
        raw = json.dumps(dict(claim="无来源", quote="猜测", url="https://example.org/"))
        self.assertEqual(
            shape("测试", "客户拜访", raw, [], True)["cards"][0]["text"], ""
        )

    def test_sources(self):
        src = dict(url="https://example.org/#faq", raw_content="只有一个原文")
        data = shape("测试", "客户拜访", "非结构化报告", [src, src], True)
        self.assertEqual(len(data["cards"]), 1)
        self.assertEqual(data["cards"][0]["kind"], "待验证")
        self.assertEqual(len(data["invalid"]), 1)
        self.assertEqual(canonical("javascript:x"), "")

    def test_match(self):
        src = dict(url="https://example.org/", raw_content="只有一个原文")
        raw = json.dumps(
            dict(claim="测试", quote="原文", url="https://example.org/#faq")
        )
        card = shape("测试", "竞品比较", raw, [src], True)["cards"][0]
        self.assertIn(card["quote"], card["text"])
        self.assertFalse(card["approved"])
