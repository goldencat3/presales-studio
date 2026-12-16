const { test } = require("node:test");
const assert = require("node:assert/strict");
const R = require("../ranking.js");
const run = (body, g = {}, prev) =>
  R.evaluate(
    "qid,expected,returned,forbidden\n" + body,
    { minSamples: 1, ...g },
    prev,
  );

test("95% 命中也会被第六位的禁用文档阻塞", () => {
  const a = R.evaluate(R.sample(1));
  assert.deepEqual(
    [a.n, a.hits, a.hitPct, a.mrr, a.leaks, a.status],
    [20, 19, 95, 0.6, 1, "未通过"],
  );
  assert.deepEqual(
    a.failures.map((x) => [x.id, x.rank, x.forbidden]),
    [
      ["Q07", 1, ["OTHER-07"]],
      ["Q14", null, []],
    ],
  );
  assert.match(a.failures[0].reason, /第 6 位/);
  const b = R.evaluate(R.sample(2), {}, a);
  assert.deepEqual([b.pass, b.hits, b.leaks, b.mrr], [true, 20, 0, 0.875]);
  assert.deepEqual(b.delta, { hitPct: 5, mrr: 0.275, leaks: -1 });
});

test("命中任意相关文档即可，每题只记一次，空返回计入分母", () => {
  const a = run("A,a|b,x|b|a,y\nB,c,,f\nC,d,d,x", { k: 2, minHitPct: 60 });
  assert.deepEqual(
    [a.n, a.hits, a.misses, a.mrr, a.status],
    [3, 2, 1, 0.5, "通过"],
  );
  assert.equal(a.failures[0].id, "B");
  assert.match(a.failures[0].reason, /未返回/);
});

test("阈值按未舍入的百分比比较，恰达门槛可通过", () => {
  const csv = "1,a,a,f\n2,b,c,f";
  assert.ok(run(csv, { minHitPct: 50 }).pass);
  assert.equal(run(csv, { minHitPct: 50.01 }).status, "未通过");
});

test("重复结果占用检索位置，多个越权文档按一道问题计数", () => {
  const a = run("A,x,a|a|x|a|b,a|b", { k: 2 });
  assert.deepEqual(
    [a.mrr, a.hits, a.leaks, a.failures[0].forbidden],
    [0, 0, 1, ["a", "b"]],
  );
  assert.match(a.warnings[0], /重复/);
});

test("问题编号、文档编号和禁用标签均为精确匹配", () => {
  const a = run("A,01,1,10\na,x,X,x2");
  assert.deepEqual([a.n, a.hits, a.leaks, a.status], [2, 0, 0, "未通过"]);
});

test("受控题集缺行，即便有效样本仍够也不能重验通过", () => {
  const v = { minSamples: 5 };
  const a = R.evaluate(R.sample(1), v);
  const subset = R.sample(2).trim().split("\r\n").slice(0, -1).join("\n");
  const b = R.evaluate(subset, v, a);
  assert.deepEqual(
    [b.n, b.hitPct, b.status, b.delta],
    [19, 100, "待核查", null],
  );
  assert.match(b.issues.join(""), /缺少 1 道题/);
});

test("标准答案或 K 改变不直接计算变化，行序重排不影响比较", () => {
  const first = run("1,a|b,a,f\n2,c,c,x");
  const same = run("2,c,c,x\n1,b|a,b,f", {}, first);
  assert.deepEqual(same.delta, { hitPct: 0, mrr: 0, leaks: 0 });
  assert.equal(run("1,a,a,f\n2,c,c,x", {}, first).delta, null);
  assert.equal(run("1,a|b,a,f\n2,c,c,x", { k: 2 }, first).delta, null);
});

test("坏行、空题号、空答案、重复题号、矛盾标注及缺列阻止验收", () => {
  const a = run(
    "A,a,a,x\nA,a,a,x\nB,,b,c\n,d,d,x\nD,d|f,d,f\nE,e,x\nF,f,a||b,z",
  );
  assert.deepEqual(
    [a.total, a.n, a.invalid, a.invalidRows.length, a.pass, a.status],
    [7, 1, 6, 5, false, "待核查"],
  );
  assert.equal(a.invalidRows[0].line, 3);
  const none = run("A,,x,y");
  assert.deepEqual(
    [none.n, none.hitPct, none.mrr, none.status],
    [0, null, null, "待核查"],
  );
});

test("缺少权限负例时不通过，任何明确越权优先阻塞", () => {
  const a = run("A,a,a,");
  assert.equal(a.status, "待核查");
  assert.equal(a.negatives, 0);
  const b = run("A,a,a|x,x\nB,,b,y", { minSamples: 5 });
  assert.equal(b.status, "未通过");
  assert.equal(b.leaks, 1);
});

test("中文 TSV、BOM、CSV 双引号和 JMeter 数据误导入", () => {
  const v = R.evaluate(
    "\uFEFF问题编号\t相关文档\t实际召回\t禁用文档\r\nQ1\tA\tA\tB\r\n",
    { minSamples: 1 },
  );
  assert.equal(v.status, "通过");
  assert.equal(run('A,"a,b","a,b",x').hits, 1);
  assert.equal(R.evaluate(R.template()).n, 2);
  assert.throws(() => R.evaluate("timeStamp,elapsed,label\n1,2,x"), /qid/);
});

test("无效结构、无效 K 和样本门槛均报错", () => {
  for (const csv of [
    "",
    "qid,expected,returned\nA,B,C",
    "qid,expected,returned,forbidden",
    'qid,expected,returned,forbidden\nA,B,C,"D',
  ]) {
    assert.throws(() => R.evaluate(csv));
  }
  for (const v of [
    { k: 0 },
    { k: 3.5 },
    { k: 101 },
    { minHitPct: 101 },
    { minHitPct: null },
    { minSamples: 0 },
    { minSamples: "" },
  ]) {
    assert.throws(() => R.evaluate(R.sample(), v));
  }
});
