"""使用内存中的合成数据和模拟 HTTPS 响应，不发送任何请求。"""

from email.parser import BytesParser
from email.policy import default
import json
import unittest
from unittest.mock import patch

import interview_ai as ai


KEY = "unit-test-fake-key"
TEXT = "演练会议纪要。必须在 3 秒内返回结果。尚未约定并发量。"
ROW = {
    "quote": "必须在 3 秒内返回结果。",
    "question": "哪些请求需要在 3 秒内返回？",
    "priority": "必须",
    "standard": "响应时间不超过 3 秒",
    "method": "记录请求时间并保留日志",
    "followup": "验收时的并发量是多少？",
}


class InterviewTests(unittest.TestCase):
    def setUp(self):
        self.connect = self.enterContext(patch("interview_ai.http.client.HTTPSConnection"))
        self.conn = self.connect.return_value
        self.response = self.conn.getresponse.return_value
        self.response.status = 200

    def reply(self, rows, **choice):
        content = json.dumps({"rows": rows})
        data = {"finish_reason": "stop", "message": {"content": content}, **choice}
        self.response.read.return_value = json.dumps({"choices": [data]}).encode()

    def test_structured_draft(self):
        self.reply([ROW])
        self.assertEqual(ai.analyze(TEXT, KEY), [ROW])
        self.connect.assert_called_once_with("api.openai.com", timeout=90)
        call = self.conn.request.call_args
        self.assertEqual(call.args, ("POST", "/v1/chat/completions"))
        self.assertEqual(call.kwargs["headers"]["Authorization"], "Bearer " + KEY)
        body = json.loads(call.kwargs["body"])
        self.assertFalse(body["store"])
        self.assertTrue(body["response_format"]["json_schema"]["strict"])
        self.assertEqual(body["messages"][-1], {"role": "user", "content": TEXT})
        self.assertNotIn(KEY, str(body))
        self.conn.close.assert_called_once()

    def test_empty_or_unsettled(self):
        self.reply([])
        self.assertEqual(ai.analyze(TEXT, KEY), [])
        self.reply([{**ROW, "standard": " ", "method": "", "followup": ""}])
        row = ai.analyze(TEXT, KEY)[0]
        for k in ("standard", "method", "followup"):
            self.assertEqual(row[k], "待确认")

    def test_no_fabricated_evidence_or_unbacked_thresholds(self):
        for change in (
            {"quote": "必须在 2 秒内返回结果。"},
            {"quote": ""},
            {"priority": "可选"},
            {"method": 3},
            {"confirmed": True},
            {"standard": "时间低于 3 毫秒"},
            {"standard": "响应时间不超过两秒"},
            {"followup": "100 人并发可以吗？"},
            {"question": "百分比高于 98% 吗？"},
        ):
            with self.subTest(change):
                self.reply([ROW, {**ROW, **change}])
                with self.assertRaises(ai.InterviewError):
                    ai.analyze(TEXT, KEY)

    def test_no_partial_or_truncated_table(self):
        for rows in ([ROW] * 26, [None], [{}], "invalid"):
            self.reply(rows)
            with self.assertRaises(ai.InterviewError):
                ai.analyze(TEXT, KEY)
        for choice in ({"finish_reason": "length"}, {"message": {"refusal": TEXT}}):
            self.reply([ROW], **choice)
            with self.assertRaises(ai.InterviewError):
                ai.analyze(TEXT, KEY)

    def test_audio_form_uses_generic_name_and_original_bytes(self):
        audio = b"sample\x00\xff\r\n"
        self.response.read.return_value = json.dumps({"text": TEXT}).encode()
        for ext in ("mp3", "m4a", "mp4", "wav", "webm"):
            self.assertEqual(ai.transcribe(audio, "." + ext.upper(), KEY), TEXT)
            call = self.conn.request.call_args
            self.assertEqual(call.args, ("POST", "/v1/audio/transcriptions"))
            content_type = call.kwargs["headers"]["Content-Type"]
            form = BytesParser(policy=default).parsebytes(
                f"Content-Type: {content_type}\r\n\r\n".encode() + call.kwargs["body"]
            )
            model, recording = form.iter_parts()
            self.assertEqual(model.get_payload(decode=True), b"gpt-transcribe")
            self.assertEqual(recording.get_filename(), "meeting." + ext)
            self.assertEqual(recording.get_payload(decode=True), audio)

    def test_invalid_inputs_rejected_locally(self):
        for audio, ext in (
            (b"", "mp3"), (b"x", "client.mp3"), (b"x", "txt"),
            (b"x" * (ai.MAX_AUDIO + 1), "wav"),
        ):
            with self.assertRaises(ai.InterviewError):
                ai.transcribe(audio, ext, KEY)
        for text, key in (("", KEY), ("a" * 50001, KEY), (TEXT, ""), (TEXT, "a\r\nb")):
            with self.assertRaises(ai.InterviewError):
                ai.analyze(text, key)
        self.connect.assert_not_called()

    def test_no_redirect_or_error_detail_disclosure(self):
        self.response.read.return_value = (TEXT + KEY).encode()
        for code in (302, 400, 401, 429, 503):
            self.conn.request.reset_mock()
            self.response.status = code
            with self.assertRaises(ai.InterviewError) as caught:
                ai.analyze(TEXT, KEY)
            self.assertNotIn(KEY, str(caught.exception))
            self.assertNotIn(TEXT, str(caught.exception))
            self.conn.request.assert_called_once()
        for error in (TimeoutError(TEXT), OSError(KEY)):
            self.conn.request.side_effect = error
            with self.assertRaises(ai.InterviewError) as caught:
                ai.transcribe(b"sample", "wav", KEY)
            self.assertNotIn(KEY, str(caught.exception))
            self.assertNotIn(TEXT, str(caught.exception))

    def test_malformed_or_oversized_response(self):
        for raw in (b"{", b"[]", b"{}", b'{"text":" "}', b" " * (ai.MAX_RESPONSE + 1)):
            self.response.read.return_value = raw
            with self.assertRaises(ai.InterviewError):
                ai.transcribe(b"sample", "wav", KEY)
            with self.assertRaises(ai.InterviewError):
                ai.analyze(TEXT, KEY)
