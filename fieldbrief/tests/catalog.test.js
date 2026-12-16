const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Catalog = require("../catalog.js");

const header = Catalog.headers.join(",");
const first = "A,搜索,方案甲,产品,混合检索,按故障码搜索,,";
const second = "B,培训,通用,服务,用户培训,客服培训,A,";
const csv = (...records) => [header, ...records].join("\r\n");

test("示例目录与下载模板一致，只有两个演练基础产品，两个组合的交付范围不同", () => {
  const items = Catalog.demo();
  const example = fs.readFileSync(path.join(__dirname, "../examples/产品与服务目录.csv"), "utf8");
  assert.deepEqual(Catalog.parse(example), items);
  assert.deepEqual(Catalog.rows([]), [Catalog.headers]);
  assert.deepEqual(items.filter((x) => x.type === "产品").map((x) => x.id), ["BL-BASE", "AZ-BASE"]);
  const capabilities = (line) => {
    const subset = items.filter((x) => x.line === "通用" || x.line === line);
    assert.equal(subset.length, 6);
    assert.ok(subset.every((x) => /模拟|演练/.test(x.description)));
    return new Set(subset.flatMap((x) => x.capabilities));
  };
  const a = capabilities("百炼"), b = capabilities("Azure");
  for (const name of ["混合检索", "导入限制", "检索筛选", "权限边界"])
    assert.ok(a.has(name) && b.has(name));
  assert.ok(a.has("重排序") && !b.has("重排序"));
  items[0].capabilities.push("内部测试");
  assert.ok(!Catalog.demo()[0].capabilities.includes("内部测试"));
});

test("UTF-8 CSV 兼容逗号、换行、转义双引号、多值和后置依赖", () => {
  const data = '\uFEFF' + csv(
    'B,"实施,培训",通用,服务,实施周期 | 用户培训,"第一行,""报价""\r\n第二行",A,',
    first,
  );
  const [service] = Catalog.parse(data);
  assert.equal(service.name, "实施,培训");
  assert.equal(service.description, '第一行,"报价"\n第二行');
  assert.deepEqual(service.capabilities, ["实施周期", "用户培训"]);
  assert.deepEqual(service.requires, ["A"]);
});

test("Excel 主表兼容省略空尾列、重排表头和多张工作表", () => {
  const tsv = [
    "产品名称\t编号\t产品线\t类型\t覆盖条件\t适用场景\t依赖编号\t互斥编号",
    "查询\tA\t甲\t产品\t混合检索｜重排序\t故障码,口语查询",
    "培训\tB\t通用\t服务\t用户培训\t客服培训\tA",
    "",
    "填表说明\t内容",
  ].join("\n");
  const items = Catalog.parse(tsv);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].capabilities, ["混合检索", "重排序"]);
  assert.deepEqual(items[1].requires, ["A"]);
  assert.deepEqual(Catalog.parse(Catalog.rows(items).map((r) => r.join("\t")).join("\n")), items);
});

test("错误表头、非目录、截断或未转义的 CSV 给出可定位提示", () => {
  assert.throws(() => Catalog.parse(""), /目录为空/);
  assert.throws(() => Catalog.parse(header), /至少填写/);
  assert.throws(() => Catalog.parse("编号,名称\nA,试点"), /产品线/);
  assert.throws(() => Catalog.parse(header + ",名称"), /表头重复/);
  assert.throws(() => Catalog.parse(csv('A,"未闭合')), /第 2 行.*未闭合/);
  assert.throws(() => Catalog.parse(csv("A,少了列")), /第 2 行列数/);
  assert.throws(() => Catalog.parse(csv('A,"搜索"异常,产品')), /引号后/);
});

test("外部目录和恢复数据都要检查编号、类型、能力及依赖字段", () => {
  assert.throws(() => Catalog.parse(csv(first, first)), /编号重复/);
  const [item] = Catalog.parse(csv(first));
  for (const patch of [
    { id: "" }, { line: "" }, { type: "报价" }, { description: "" },
    { capabilities: [] }, { capabilities: ["检索", "检索"] },
    { requires: "A" }, { excludes: [""] },
  ]) assert.throws(() => Catalog.validate([{ ...item, ...patch }]));
  assert.throws(() => Catalog.parse(csv(first.replace("混合检索", "混合检索||重排序"))), /覆盖条件/);
});

test("依赖和互斥编号须存在，自依赖和间接循环均不能导入", () => {
  assert.throws(() => Catalog.parse(csv(second)), /依赖编号不存在.*A/);
  assert.throws(() => Catalog.parse(csv(first + "C")), /互斥编号不存在.*C/);
  const [a, b] = Catalog.parse(csv(first, second));
  assert.throws(() => Catalog.validate([{ ...a, requires: ["A"] }]), /循环依赖/);
  assert.throws(() => Catalog.validate([{ ...a, requires: ["B"] }, b]), /A → B → A/);
});

test("直接和间接依赖不能包含互斥项，不矛盾的共用前置服务可以组合", () => {
  const [a, b] = Catalog.parse(csv(first, second));
  const c = { ...b, id: "C", requires: ["A", "B"] };
  Catalog.validate([a, b, c]);
  assert.throws(() => Catalog.validate([a, { ...b, excludes: ["A"] }]), /互斥/);
  assert.throws(() => Catalog.validate([a, b, { ...c, requires: ["B"], excludes: ["A"] }]), /互斥/);
});

test("目录导入和工作区恢复均限制为 100 条", () => {
  const records = Array.from({ length: 100 }, (_, i) => first.replace("A,", "P" + i + ","));
  const items = Catalog.parse(csv(...records));
  assert.equal(items.length, 100);
  assert.throws(() => Catalog.parse(csv(...records, first)), /100/);
  assert.throws(() => Catalog.validate([...items, items[0]]), /100/);
});
