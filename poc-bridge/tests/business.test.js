const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { app } = vm.runInNewContext(
  fs.readFileSync(require.resolve("../business.js"), "utf8") +
    "\n;({app:Bridge})",
  {
    Metrics: require("../metrics.js"),
    Handoff: require("../handoff.js"),
    POC: require("../engine.js"),
    now: () => "2026-12-16",
    day: () => "2026-12-16",
    uid: () => "trial-demo",
    who: () => "演练",
    cut: (x) => x,
  },
);
test("单项复测通过并未解除其他交付阻塞", () => {
  const p = app.seed()[0];
  assert.equal(app.decision(p).pending.length, 2);
  app.record(p.rows[0], { status: "通过" });
  assert.equal(app.decision(p).pending.length, 1);
  assert.equal(p.rows[0].runs.length, 2);
  app.record(p.rows[2], { status: "通过" });
  assert.equal(app.decision(p).headline, "需确认剩余风险");
});
test("修改验收口径后仍保存原始证据", () => {
  const p = app.seed()[0],
    r = p.rows[1];
  assert.equal(app.status(r), "通过");
  const before = r.standard;
  r.standard = "新版要求";
  r.ver++;
  assert.equal(app.status(r), "待验证");
  assert.equal(r.runs[0].standard, before);
});
test("未澄清的事项不可直接通过", () => {
  const p = app.seed()[0];
  assert.throws(() => app.record(p.rows[5], { status: "通过" }), /确认/);
  assert.equal(app.status(p.rows[5]), "待澄清");
});
test("工作簿有明细、失败归因和整改分表", () => {
  const p = app.seed()[0];
  const sheets = app.sheets(p);
  assert.equal(sheets[1].rows.length, 7);
  assert.equal(sheets[3].rows.length, 5);
  for (const s of sheets)
    assert.ok(s.rows.every((r) => r.length === s.rows[0].length));
});
test("篡改首轮结论无法改变交付门槛", () => {
  const p = app.seed()[0];
  app.validate(p);
  p.rows[0].runs[0].status = "通过";
  assert.throws(() => app.validate(p), /结论不一致/);
});
test("存档统计与门槛不符时拒绝恢复", () => {
  const p = app.seed()[0];
  p.rows[0].gate.p95Ms = 1000;
  assert.throws(() => app.validate(p), /门槛/);
});

test("报告和工作簿区分同版复测、当前结论与旧版记录", () => {
  const p = app.seed()[0], r = p.rows[1];
  app.record(r, { status: "未通过", observed: "第二轮失败" });
  const scope = () => {
    const [labels, ...rows] = app.sheets(p)[1].rows;
    return rows.filter((row) => row[0] === r.key)
      .map((row) => row[labels.indexOf("结果适用范围")]);
  };
  assert.equal(scope().join("/"), "已被复测替代/当前结论");
  assert.match(app.report(p), /已被复测替代/);
  r.ver++;
  assert.ok(scope().every((v) => v.startsWith("旧版")));
  assert.match(app.report(p), /旧版 · 不计入当前验收/);
  assert.equal(app.status(r), "待验证");
});
test("明确的书面门槛与计算参数冲突不可登记，秒和毫秒按单位比较", () => {
  const p = app.seed()[0], r = p.rows[0];
  r.standard = "P95 ≤ 3 秒，错误率不超过 1%";
  assert.equal(app.status(r), "未通过");
  r.standard = "P95 ≤ 2000 ms";
  assert.equal(app.status(r), "待澄清");
  assert.throws(() => app.record(r, { status: "通过" }), /P95/);
  r.standard = "错误率 <= 0.5％";
  assert.throws(() => app.record(r, { status: "通过" }), /错误率/);
  r.type = "检索";
  r.rankGate = { k: 5, minSamples: 20, minHitPct: 90 };
  r.standard = "前五命中率至少 98%";
  assert.throws(() => app.record(r, { status: "通过" }), /命中率/);
});
test("读取旧存档时撤回已停用条款的错误确认，保留原轮次且只修复一次", () => {
  const p = app.seed()[0], r = p.rows[1];
  p.sign = { name: "复核人" };
  p.docs.find((d) => d.id === r.basis).active = false;
  app.validate(p);
  app.validate(p);
  assert.equal(r.ver, 2);
  assert.equal(r.runs[0].status, "通过");
  assert.equal(app.status(r), "待澄清");
  assert.equal(p.sign, null);
});
test("书面 Hit@1 不可套用前五结果，即使相同题库的 Hit@5 达标", () => {
  const Ranking = require("../ranking.js");
  const r = app.seed()[0].rows[1];
  r.type = "检索";
  r.rankGate = { k: 5, minSamples: 20, minHitPct: 90 };
  const csv = Ranking.sample(2);
  assert.equal(Ranking.evaluate(csv, r.rankGate).hitPct, 100);
  assert.equal(Ranking.evaluate(csv, { ...r.rankGate, k: 1 }).hitPct, 75);
  for (const standard of ["Hit@1 ≥ 90%", "正确段落进入前一的比例至少 90%"]) {
    r.standard = standard;
    assert.throws(() => app.record(r, { status: "通过" }), /请统一检查条数/);
  }
});

function returnedText(book) {
  return book.map((s) => s.rows.map((row) => row.map((v) =>
    String(v ?? "").replace(/[\r\n\t]+/g, " "),
  ).join("\t")).join("\n")).join("\n\n");
}
function fillResult(sheet, ...rows) {
  sheet.rows[5][1] = "演练 UAT";
  sheet.rows[5][3] = "工单 T-03";
  sheet.rows.push(...rows);
}

test("执行计划覆盖全部需求，仅为已确认且未通过的任务生成回填表", () => {
  const p = app.seed()[0];
  const book = app.executionBook(p);
  assert.equal(book[0].rows.length, 9);
  assert.equal(book.map((s) => s.name).join("/"), "执行计划/R01-性能/R03-功能/R08-功能");
  assert.match(book[0].rows[6].join(" "), /先确认条件/);
  assert.ok(book.slice(1).every((s) => s.rows.length === 7));
  assert.throws(() => app.readResult(p, p.rows[5], returnedText(book)), /已确认/);
  assert.equal(app.executionBook(p, [p.rows[2]]).length, 2);
});

test("功能回填只生成待复核的表单数据，登记后旧轮次不能重复导入", () => {
  const p = app.seed()[0], r = p.rows[2];
  const book = app.executionBook(p);
  fillResult(book[2], ["核对 38 条记录", "通过"]);
  const raw = returnedText(book), values = app.readResult(p, r, raw);
  assert.equal(values.observed, "核对 38 条记录");
  assert.equal(values.evidence, "工单 T-03");
  assert.equal(app.status(r), "未通过");
  app.record(r, { ...values, status: "未通过" });
  assert.throws(() => app.readResult(p, r, raw), /轮次/);
});

test("空证据、错误状态、未填明细和多行功能结论不能导入", () => {
  const p = app.seed()[0], r = p.rows[2];
  const book = app.executionBook(p, [r]);
  const read = () => app.readResult(p, r, returnedText(book));
  assert.throws(read, /B6/);
  fillResult(book[1]);
  assert.throws(read, /第 8 行/);
  book[1].rows.push(["观察结果", "正常"]);
  assert.throws(read, /核验结果/);
  book[1].rows.push(["观察结果", "通过"]);
  assert.throws(read, /一行/);
});

test("不同项目、验收标准、用例、版本以及重复工作表均不可套用", () => {
  const p = app.seed()[0], r = p.rows[2];
  const book = app.executionBook(p, [r]);
  fillResult(book[1], ["观察结果", "待核查"]);
  const raw = returnedText(book);
  assert.throws(() => app.readResult({ ...p, id: "other" }, r, raw), /项目/);
  assert.throws(() => app.readResult(p, { ...r, standard: "新版" }, raw), /条件/);
  assert.throws(() => app.readResult(p, p.rows[7], raw), /一张/);
  assert.throws(() => app.readResult(p, { ...r, ver: 2 }, raw), /条件/);
  assert.throws(() => app.readResult(p, r, raw + "\n\n" + raw), /一张/);
});

test("回填逐请求数据交给原有评测器，保留指定接口并核算耗时和失败数", () => {
  const p = app.seed()[0], r = p.rows[0];
  const Metrics = require("../metrics.js");
  const book = app.executionBook(p);
  const data = Metrics.sample(2).trim().split("\n").slice(1).map((line) => {
    const [time, ms, label, , , , ok] = line.split(",");
    return [time, label, ms, ok];
  });
  fillResult(book[1], ...data);
  const { csv } = app.readResult(p, r, returnedText(book));
  const m = Metrics.evaluate(csv, r.gate);
  assert.equal(m.n, 200);
  assert.equal(m.failed, 1);
  assert.equal(m.p95, 2131);
  assert.equal(m.status, "通过");
});

test("回填检索题库保留原始顺序、文档编号中的逗号和空召回，越权仍阻塞", () => {
  const p = app.seed()[0], r = p.rows[2];
  r.type = "检索";
  r.rankGate = { k: 1, minSamples: 2, minHitPct: 50 };
  const book = app.executionBook(p, [r]);
  fillResult(book[1], ["Q1", "A,1", "A,1|C", "C"], ["Q2", "B"]);
  const { csv } = app.readResult(p, r, returnedText(book));
  const m = require("../ranking.js").evaluate(csv, r.rankGate);
  assert.equal(m.hitPct, 50);
  assert.equal(m.leaks, 1);
  assert.equal(m.invalid, 0);
  assert.equal(m.status, "未通过");
});

test("客户确认的验证方法同时出现在执行计划和任务回填表", () => {
  const p = app.seed()[0];
  const method = "先复现时间边界，再逐条核对。";
  p.rows[2].method = method;
  const book = app.executionBook(p);
  for (const sheet of [book[0], book[2]]) assert.ok(sheet.rows.flat().some(v => String(v).includes(method)));
  assert.ok(app.report(p).includes(method));
});
