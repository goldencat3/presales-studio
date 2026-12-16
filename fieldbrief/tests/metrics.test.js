const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../metrics.js");

test("导入多来源，包括 Markdown 标题、元信息和中文日期", () => {
  const docs = S.importText(
    "\uFEFF---\r\ntitle: 华东产品页\r\ndate: 2026年5月1日\r\nurl: https://example.org/cloud\r\n---\r\n日志保留 7 天。\r\n---\r\n# 交付说明\r\nhttps://example.org/package\r\n仅专业版支持导出。",
  );
  assert.deepEqual(
    docs.map((d) => d.title),
    ["华东产品页", "交付说明"],
  );
  assert.equal(docs[0].date, "2026-05-01");
  assert.equal(docs[1].date, "未知");
  assert.equal(docs[1].url, "https://example.org/package");
  assert.equal(S.extract(docs[1])[0].line, 3);
  assert.notEqual(docs[1].id, docs[0].id);
});
test("来源内重复主张只记一篇，缺失正文的模型回答不可进入原文", () => {
  const pkg = require("../examples/sdk-replay.json");
  const cards = [
    ...pkg.cards,
    ...pkg.cards,
    { claim: "无依据", quote: "无依据" },
  ];
  const docs = S.importText(JSON.stringify({ ...pkg, cards }));
  assert.equal(docs.length, 1);
  assert.ok(docs[0].text.includes("EAS模型在线部署"));
  assert.throws(() => S.importText({ cards: [cards.at(-1)] }), /正文/);
});
test("可导入提取过的 PDF 多页，UTF-16 偏移可还原汉字、emoji、版本和小数", () => {
  const [d] = S.importText({
    id: "p1",
    pages: [
      "🐳 项目参数\n云助手版本 2.4.1。",
      { text: "支持 Linux。最大文件大小为 1.5 GB。" },
    ],
  });
  const hits = S.extract(d);
  for (const h of hits) {
    assert.equal(h.quote, d.text.slice(h.start, h.end));
    assert.equal(h.docId, "p1");
    assert.ok(h.snippet.includes(h.quote));
  }
  assert.equal(hits.find((h) => h.value === "1.5 GB").page, 2);
  assert.equal(hits.find((h) => h.value === "版本 2.4.1").page, 1);
});
test("避免将错误链接、二进制或损坏 JSON 当成证据", () => {
  for (const url of [
    "javascript:alert(1)",
    "https://name:pwd@example.org",
    "ftp://example.org/a",
  ]) {
    const [d] = S.importText("有正文", { url });
    assert.equal(d.url, "");
  }
  assert.throws(() => S.importText("%PDF-1.7..."), /提取/);
  assert.throws(() => S.importText("{}"), /正文/);
  assert.throws(() => S.importText('[{"text":}'), /解析/);
  assert.throws(
    () => S.importText(Array.from({ length: 501 }, () => "正文")),
    /分批/,
  );
});
test("数值不丢上下限、单位和报价周期，空白日期保持未知", () => {
  const [doc] = S.importText(
    "服务费用为 1,280.00 元/月。可用性不低于 99.95%。延时为 10–20 ms。总调用量为 100,000 次/天。",
  );
  const values = S.extract(doc).map((h) => h.value);
  assert.deepEqual(
    new Set(values),
    new Set(["1,280.00 元/月", "不低于 99.95%", "10–20 ms", "100,000 次/天"]),
  );
  assert.equal(doc.date, "未知");
});
test("句子排序返回受版本约束的原文，兼顾关键词与精确短语", () => {
  const docs = S.importText([
    { id: "A", text: "存储支持扩容。仅专业版支持日志导出。" },
    { id: "B", text: "仅支持导出 CSV。本平台不提供审计日志。" },
  ]);
  assert.equal(
    S.search(docs, "日志导出", 1)[0].quote,
    "仅专业版支持日志导出。",
  );
  assert.equal(S.search(docs, "csv")[0].docId, "B");
  assert.deepEqual(S.search(docs, "量子计算"), []);
  assert.equal(S.search(docs, "导出", 0).length, 0);
  assert.deepEqual(
    S.search(docs, "", 2).map((x) => x.docId),
    ["A", "B"],
  );
  docs[0].text = "新版本移除旧模块。";
  assert.equal(
    S.search(docs, "日志导出").some((h) => h.docId === "A"),
    false,
  );
});
test("相同原句按来源去重，第二来源仍是独立记录", () => {
  const docs = S.importText([
    { text: "允许用户重置密码。允许用户重置密码。", title: "官方资料" },
    { text: "允许用户重置密码。", title: "渠道资料" },
  ]);
  const hits = S.search(docs, "用户");
  assert.deepEqual(
    hits.map((h) => h.title),
    ["官方资料", "渠道资料"],
  );
});
test("跨月和闰年计算资料年龄，未知和未来日期均需复核", () => {
  const fresh = (date, limit = 1) => S.freshness({ date }, limit, "2024-03-01");
  assert.equal(fresh("2024-02-29").days, 1);
  assert.equal(fresh("2024-02-29").stale, false);
  assert.equal(fresh("2024-02-28").stale, true);
  assert.equal(fresh("2023-02-29").days, null);
  assert.equal(fresh("未知").stale, true);
  assert.equal(fresh("2024-03-02").days, -1);
  assert.equal(fresh("2024-03-02").stale, true);
});
test("变更比对忽略句序，保留重复次数和计量单位大小写", () => {
  const a = { text: "支持 HTTP。传输速率为 1 Mb/s。支持 HTTP。" };
  const b = { text: "传输速率为 1 MB/s。支持 HTTP。" };
  assert.deepEqual(S.diff(a, b), {
    added: ["传输速率为 1 MB/s。"],
    removed: ["传输速率为 1 Mb/s。", "支持 HTTP。"],
    unchanged: 1,
    changed: true,
  });
  assert.equal(
    S.diff("额外  20 元。可用。", "可用。\n额外 20 元。").changed,
    false,
  );
});
test("仅比较相同厂商和指标，排除推测、撤销项和可直接换算的等值时间", () => {
  const item = { vendor: "示例云", field: "试用版留存", value: "7天" };
  const peers = [
    { ...item, field: "试用版 留存", value: "168 小时" },
    { ...item, vendor: "另一家", value: "30 天" },
    { ...item, field: "专业版留存", value: "30 天" },
    { ...item, kind: "分析推断", value: "31天" },
    { ...item, excluded: true, value: "90天" },
    { ...item, value: "" },
  ];
  assert.deepEqual(S.conflicts([item, ...peers]), []);
  assert.deepEqual(S.conflicts([item, { ...item, value: "30天" }]), [
    { i: 0, j: 1, field: item.field, left: "7天", right: "30天" },
  ]);
});
test("端到端演练，两个来源产生不同留存期并定位异常原文", () => {
  const docs = S.importText(
    "标题：官方文档\n试用版日志保留 7 天。\n---\n标题：合作伙伴\n试用版日志保留 30 天。",
  );
  const results = docs.flatMap((d) => S.extract(d));
  const [conflict] = S.conflicts(results);
  assert.equal(conflict.field, "试用版日志保留");
  assert.equal(results[conflict.j].quote, "试用版日志保留 30 天。");
});

test("字节和比特保留大小写，不把数值相同的不同量纲误去重", () => {
  const [d] = S.importText("速率限制为 8 Mb/s。速率限制为 8 MB/s。");
  const hits = S.extract(d);
  assert.equal(hits.length, 2);
  assert.equal(S.conflicts(hits).length, 1);
});
test("分组比较厂商，允许使用同一手册评估不同厂商的产品资料", () => {
  const shared = {
    url: "https://example.org/",
    text: "基础版保留日志 30 天。",
    id: "a",
  };
  const docs = S.importText([
    { ...shared, vendor: "甲" },
    { ...shared, vendor: "乙" },
  ]);
  assert.equal(docs.length, 2);
  assert.notEqual(docs[0].id, docs[1].id);
  assert.equal(S.extract(docs[1])[0].vendor, "乙");
});
