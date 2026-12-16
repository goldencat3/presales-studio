const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const Catalog = require("../catalog.js");
const Solutions = require("../solutions.js");

const source = (name) => fs.readFileSync(require.resolve("../" + name), "utf8");
const { Field, SolutionUI: ui } = vm.runInNewContext(
  source("solution_ui.js") + "\n" + source("business.js") + "\n;({Field, SolutionUI})",
  {
    Catalog, Solutions,
    Sources: require("../metrics.js"),
    Corpus: require("../corpus.js"),
    day: () => "2026-12-16",
    uid: () => "selection-demo",
    pct: (n, d) => d ? Math.round(100 * n / d) : 0,
  },
);
const plans = () => [
  { name: "甲方组合", items: ["BL-BASE", "BL-IMPL", "DOC", "GOV"] },
  { name: "乙方组合", items: ["AZ-BASE", "AZ-IMPL", "DOC", "GOV"] },
];
function reviewed() {
  const p = Field.seed()[0];
  ui.apply(p, plans());
  for (const k of [0, 1]) {
    p.tests[0].scores[k] = { rating: "满足", ref: k, evidence: "模拟复核记录" };
  }
  p.costNeedsReview = false;
  return p;
}

test("首次采用目录组合后，权重、资料、证据和原始成本数值保留，评分及成本需复核", () => {
  const p = Field.seed()[0];
  const retained = () => JSON.stringify([
    p.docs, p.cards, p.costs, p.tests.map(({ field, weight, must }) => [field, weight, must]),
  ]);
  const snapshot = retained();
  assert.equal(Field.score(p, 0).lo, 25);
  ui.apply(p, plans());
  ui.validate(p);
  assert.equal(retained(), snapshot);
  assert.equal(p.costNeedsReview, true);
  assert.ok(p.tests.every((t) => t.scores.every((r) =>
    r.rating === "待验证" && r.ref === -1 && r.evidence === "")));
  assert.equal(Field.score(p, 0).lo, 0);
  assert.equal(Field.score(p, 1).lo, 0);
  assert.ok(ui.suppliers(p, 0).includes("百炼"));
  assert.ok(!ui.suppliers(p, 0).includes("Azure"));
  assert.ok(!ui.suppliers(p, 0).includes("通用"));
});

test("重新排序已选项不撤销审核，更名或调整配套只撤回受影响列", () => {
  const p = reviewed(), columns = plans();
  columns[0].items.reverse();
  ui.apply(p, columns);
  assert.ok(!p.costNeedsReview);
  assert.ok(p.tests[0].scores.every((r) => r.rating === "满足"));
  ui.apply(p, [{ ...columns[0], name: "更名组合" }, null]);
  assert.equal(p.tests[0].scores[0].rating, "待验证");
  assert.equal(p.tests[0].scores[1].rating, "满足");
  assert.equal(p.costNeedsReview, true);
  p.costNeedsReview = false;
  columns[1].items.push("TRAIN");
  ui.apply(p, [null, columns[1]]);
  assert.equal(p.tests[0].scores[1].rating, "待验证");
  assert.equal(p.costNeedsReview, true);
  assert.equal(p.a, "更名组合");
});

test("互斥、缺失依赖、同名及完全相同的组合均不写入，第二列失败不影响第一列", () => {
  const p = reviewed(), [a, b] = plans();
  const before = JSON.stringify(p);
  for (const [bad, pattern] of [
    [{ ...b, items: ["AZ-BASE", "BL-BASE"] }, /互斥/],
    [{ ...b, items: ["AZ-IMPL"] }, /需要/],
    [{ ...b, name: "新名称" }, /不同名称/],
    [{ ...b, items: [...a.items].reverse() }, /完全相同/],
  ]) {
    assert.throws(() => ui.apply(p, [{ ...a, name: "新名称" }, bad]), pattern);
    assert.equal(JSON.stringify(p), before);
  }
});

test("目录更新只撤回引用发生变化的组合，共用服务变更影响两列", () => {
  const p = reviewed();
  const changed = Catalog.demo();
  changed.find((r) => r.id === "TRAIN").description = "未采用的培训服务变更";
  ui.replaceCatalog(p, changed);
  assert.ok(!p.costNeedsReview);
  assert.ok(p.bundles.every(Boolean));
  const next = structuredClone(changed);
  next.find((r) => r.id === "BL-IMPL").description = "实施范围调整";
  ui.replaceCatalog(p, next);
  assert.equal(p.bundles[0], null);
  assert.ok(p.bundles[1]);
  assert.equal(p.tests[0].scores[0].rating, "待验证");
  assert.equal(p.tests[0].scores[1].rating, "满足");
  assert.equal(p.costNeedsReview, true);
  const other = reviewed(), shared = Catalog.demo();
  shared.find((r) => r.id === "GOV").description = "访问控制范围变化";
  ui.replaceCatalog(other, shared);
  assert.ok(other.bundles.every((b) => b === null));
  assert.ok(other.tests[0].scores.every((r) => r.rating === "待验证"));
});

test("目录删除或损坏不留下错误引用，导出只包含仍有效的组合", () => {
  const p = reviewed();
  const before = JSON.stringify(p);
  assert.throws(() => ui.replaceCatalog(p, Catalog.demo().filter((r) => r.id !== "AZ-BASE")));
  assert.equal(JSON.stringify(p), before);
  assert.equal(ui.rows(p).length, 8);
  const extended = plans()[0];
  extended.items.push("TRAIN");
  ui.apply(p, [extended, null]);
  assert.equal(ui.rows(p).length, 9);
  ui.replaceCatalog(p, Catalog.demo().filter((r) => r.id !== "TRAIN"));
  assert.equal(ui.rows(p).length, 4);
  assert.ok(ui.rows(p).every((row) => row[0] === p.b && row.length === 8));
  p.bundles[1].items.push("不存在");
  assert.throws(() => ui.validate(p), /方案组合/);
});

test("没有成本测算的空白项目不产生旧成本提醒，未设条件时不输出虚假百分比", () => {
  const p = {
    a: "A", b: "B", goal: "故障码", tests: [], questions: [],
    catalog: Catalog.demo(),
  };
  ui.apply(p, [plans()[0], null]);
  assert.ok(!p.costNeedsReview);
  assert.equal(p.b, "B");
  assert.ok(ui.rows(p).every((row) => row[6] === "未设置评分条件"));
});

test("组合更名后仍可关联原产品线证据，不能误用另一厂商、错误维度或未选服务", () => {
  const p = reviewed();
  assert.equal(Field.score(p, 0).lo, 25);
  assert.equal(Field.score(p, 1).lo, 25);
  const first = p.tests[0].scores[0];
  first.ref = 1;
  assert.equal(Field.score(p, 0).lo, 0);
  first.ref = 2;
  assert.equal(Field.score(p, 0).lo, 0);
  first.ref = 0;
  p.cards[0].vendor = "未选的实施服务";
  assert.equal(Field.score(p, 0).lo, 0);
  p.cards[0].vendor = "知识库实施服务";
  assert.equal(Field.score(p, 0).lo, 25);
  p.cards[0].review = "";
  assert.equal(Field.score(p, 0).lo, 0);
});

test("旧总成本不进入简报与工作簿，组合覆盖和证据评级分别展示，交接单保留原边界", () => {
  const p = Field.seed()[0];
  ui.apply(p, plans());
  Field.validate(p);
  assert.equal(Field.cost(p, 0), null);
  const markdown = Field.report(p);
  assert.match(markdown, /方案组合与拟交付范围/);
  assert.match(markdown, /知识库实施服务/);
  assert.match(markdown, /成本待复核/);
  assert.doesNotMatch(markdown, /个月估算/);
  const sheets = Field.sheets(p);
  const costs = sheets.find((s) => s.name === "成本假设");
  assert.ok(costs.rows.slice(1).every((r) => r[8] === "" && r[9].includes("待复核")));
  const combinations = sheets.find((s) => s.name === "方案组合");
  assert.equal(combinations.rows.length, 9);
  assert.ok(combinations.rows.every((r) => r.length === 8));
  assert.match(combinations.rows[1][6], /100% 加权覆盖/);
  assert.equal(sheets.find((s) => s.name === "比较矩阵").rows[1][3], "待验证");
  assert.doesNotMatch(JSON.stringify(Field.packet(p)), /知识库实施服务|甲方组合|BL-BASE/);
});

test("恢复组合存档拒绝重复组合、无效依赖和错误成本复核类型", () => {
  const p = reviewed();
  Field.validate(p);
  p.bundles[1] = { items: [...p.bundles[0].items].reverse() };
  assert.throws(() => Field.validate(p), /重复/);
  p.bundles[1] = { items: ["AZ-IMPL"] };
  assert.throws(() => Field.validate(p), /组合无效/);
  p.bundles[1] = null;
  p.costNeedsReview = "false";
  assert.throws(() => Field.validate(p), /成本复核/);
});
