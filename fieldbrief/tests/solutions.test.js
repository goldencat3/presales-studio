const test = require("node:test");
const assert = require("node:assert/strict");
const { recommend, evaluate } = require("../solutions.js");
const Catalog = require("../catalog.js");

function item(id, capabilities, extra = {}) {
  return {
    id, name: id, line: "通用", type: "产品", capabilities,
    requires: [], excludes: [], description: "", ...extra,
  };
}
function service(id, capabilities, extra = {}) {
  return item(id, capabilities, { type: "服务", ...extra });
}
const tests = [
  { field: "检索", weight: 80, must: false },
  { field: "隔离", weight: 20, must: true },
];

test("两套演练方案以各自基础产品为核心，补充实施、文档与权限服务", () => {
  const items = Catalog.demo(), original = structuredClone(items);
  const criteria = ["混合检索", "重排序", "导入限制", "检索筛选", "权限边界"]
    .map((field, i) => ({ field, weight: [25, 15, 15, 15, 30][i], must: !i || i === 4 }));
  const brief = "客服跨产品线查询故障码和手册。代理商不能查看内部折扣。";
  const options = recommend(items, criteria, brief);
  assert.deepEqual(options.map((o) => o.items), [
    ["BL-BASE", "BL-IMPL", "DOC", "GOV"],
    ["AZ-BASE", "AZ-IMPL", "DOC", "GOV"],
  ]);
  assert.deepEqual(options.map((o) => evaluate(items, criteria, brief, o.items).score), [100, 85]);
  assert.match(options[0].reason, /故障码/);
  assert.doesNotMatch(options[0].reason, /“障码”/);
  assert.deepEqual(items, original);
});

test("同一维度不重复计分，必须项缺口优先于更高的加权覆盖率", () => {
  const items = [item("A", ["检索"]), item("B", ["隔离"]), service("C", ["检索"])];
  const result = evaluate(items, tests, "快速检索", ["A", "C", "A"]);
  assert.equal(result.score, 80);
  assert.deepEqual(result.coverage, [["A", "C"], []]);
  assert.deepEqual(result.missing, ["隔离"]);
  assert.match(result.reason, /未覆盖的必须项有隔离/);
  assert.equal(recommend(items.slice(0, 2), tests, "")[0].items[0], "B");
});

test("先按加权覆盖排序，再优先选择另一产品线，单产品不凑第二套", () => {
  const items = [
    item("A", ["检索", "隔离"], { line: "甲" }),
    item("B", ["检索", "隔离"], { line: "甲" }),
    item("C", ["隔离"], { line: "乙" }),
  ];
  assert.deepEqual(recommend(items, tests, "").map((x) => x.items[0]), ["A", "C"]);
  assert.equal(recommend(items.slice(0, 2), tests, "").length, 2);
  assert.equal(recommend(items.slice(0, 1), tests, "").length, 1);
  items[1].requires = ["A"];
  assert.equal(recommend(items.slice(0, 2), tests, "").length, 1);
});

test("按原维度名精确匹配，同分时优先符合客户描述的产品", () => {
  const items = [
    item("A", ["文档检索", "隔离"], { description: "仓储盘点" }),
    item("B", ["隔离"], { description: "海外客服知识库" }),
  ];
  const brief = "海外客服知识库";
  const best = recommend(items, tests, brief)[0];
  assert.deepEqual(best.items, ["B"]);
  assert.match(best.reason, /海外客服知识库/);
  assert.deepEqual(evaluate(items, tests, brief, ["A"]).coverage, [[], ["A"]]);
});

test("递归依赖需完整，服务与核心产品的单向互斥也生效", () => {
  const items = [
    item("P", ["检索"], { excludes: ["X"] }),
    service("D", ["准备"], { requires: ["P"] }),
    service("S", ["隔离"], { requires: ["D"] }),
    service("X", ["隔离"]),
  ];
  assert.deepEqual(recommend(items, tests, "")[0].items.sort(), ["D", "P", "S"]);
  assert.match(evaluate(items, tests, "", ["P", "S"]).issues.join(), /还需要 D/);
  assert.match(evaluate(items, tests, "", ["P", "X"]).issues.join(), /互斥/);
  assert.deepEqual(evaluate(items, tests, "", ["P", "D", "S"]).issues, []);
});

test("缺核心、未知项、跨产品线和循环依赖均提示，无法搭配时不产生虚构方案", () => {
  const items = [
    item("A", ["检索"], { line: "甲", requires: ["B"] }),
    service("B", ["隔离"], { line: "乙" }),
  ];
  assert.deepEqual(recommend(items, tests, ""), []);
  assert.match(evaluate(items, tests, "", ["A", "B"]).issues.join(), /跨产品线/);
  assert.match(evaluate(items, tests, "", ["B"]).issues.join(), /核心产品/);
  assert.match(evaluate(items, tests, "", ["X"]).issues.join(), /找不到 X/);
  items[1].line = "甲";
  items[1].requires.push("A");
  assert.match(evaluate(items, tests, "", ["A", "B"]).issues.join(), /循环/);
  assert.deepEqual(recommend(items, tests, ""), []);
});

test("没有评价维度时只用文字匹配，不凭空打分或推荐无关方案", () => {
  const items = [item("A", ["日志管理"], { description: "工厂 E104 维修手册" })];
  const rec = recommend(items, [], "e104 故障码");
  assert.equal(rec.length, 1);
  const assessment = evaluate(items, [], "e104 故障码", rec[0].items);
  assert.equal(assessment.score, 0);
  assert.match(assessment.reason, /未评分/);
  assert.match(assessment.reason, /e104/);
  assert.deepEqual(recommend(items, [], "邮件营销"), []);
  assert.deepEqual(recommend(items, tests, ""), []);
});

test("前一个服务与后续必须能力冲突时能够保留可行替代路径", () => {
  const items = [
    item("A", ["基础"]),
    service("S1", ["检索"], { excludes: ["S2"] }),
    service("S2", ["隔离"]),
    service("S3", ["检索"]),
  ];
  assert.deepEqual(recommend(items, tests, "")[0].items, ["A", "S2", "S3"]);
});

test("100 项目录中剔除重复覆盖与无关服务，结果可重复", () => {
  const items = Array.from({ length: 100 }, (_, i) => i < 50
    ? item("P" + i, ["检索"])
    : service("S" + i, [i % 2 ? "隔离" : "其他"]));
  const options = recommend(items, tests, "");
  assert.equal(options.length, 2);
  assert.ok(options.every((o) => o.items.length === 2));
  assert.deepEqual(recommend(items, tests, ""), options);
});
