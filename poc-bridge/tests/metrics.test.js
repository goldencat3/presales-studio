const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../metrics.js");

const one = { minSamples: 1 };
const result = (csv, extra = {}, previous) =>
  M.evaluate(csv, { ...one, ...extra }, previous);

test("两轮合成压测与仓库文件保持一致，复测跨越验收线", () => {
  for (const n of [1, 2]) {
    const raw = fs.readFileSync(
      path.join(__dirname, "..", "examples", "round-" + n + ".csv"),
      "utf8",
    );
    assert.equal(raw.replaceAll("\r", ""), M.sample(n).replaceAll("\r", ""));
  }
  const a = M.evaluate(M.sample(1)),
    b = M.evaluate(M.sample(2), {}, a);
  assert.deepEqual(
    [a.n, a.failed, a.p95, a.p99, a.status, a.issues.length],
    [300, 4, 4280, 9000, "未通过", 2],
  );
  assert.deepEqual(
    [b.n, b.failed, b.p95, b.p99, b.pass],
    [300, 1, 2097, 3625, true],
  );
  assert.deepEqual(b.delta, {
    p95: -2183,
    p95Pct: -51.005,
    errorPct: -1,
    rps: 0,
  });
  assert.throws(() => M.sample(3), /轮次/);
});

test("按接口筛选并比较历史，合成样本无客户原文", () => {
  const filter = { label: "审计查询" };
  assert.deepEqual(M.labels(M.sample(1)), ["审计查询", "资料下载"]);
  const a = M.evaluate(M.sample(1), filter);
  const b = M.evaluate(M.sample(2), filter, a);
  assert.deepEqual(
    [
      b.n,
      b.total,
      b.groups.length,
      b.errorPct,
      b.p95,
      b.delta.p95,
      b.delta.p95Pct,
      b.delta.errorPct,
    ],
    [200, 300, 2, 0.5, 2131, -2329, -52.22, -1.5],
  );
  assert.equal(b.groups[1].n, 100);
  assert.equal(b.groups[1].p95, 1009);
  assert.ok(!JSON.stringify(b).includes("Gateway Timeout"));
});

test("全部请求均参与排序。100 个请求时取第 95 个并允许恰好达到阈值", () => {
  const raw = [
    "duration_ms,success",
    ...Array.from({ length: 100 }, (_, i) => 100 - i + "," + (i > 0)),
  ].join("\n");
  const x = M.evaluate(raw, { p95Ms: 95, maxErrorPct: 1 });
  assert.deepEqual(
    [x.p50, x.p95, x.p99, x.max, x.mean, x.pass],
    [50, 95, 99, 100, 50.5, true],
  );
  assert.equal(M.evaluate(raw, { p95Ms: 94.9 }).status, "未通过");
  assert.equal(M.evaluate(raw, { maxErrorPct: 0.9999 }).status, "未通过");
});

test("中文 BOM、分号、制表符和小数毫秒可导入", () => {
  const a = M.evaluate(M.template());
  assert.deepEqual(
    [a.status, a.n, a.failed, a.rps],
    ["待核查", 2, 1, 0.487805],
  );
  for (const sep of [";", "\t", ","]) {
    const raw =
      "\uFEFF请求耗时（毫秒）" +
      sep +
      "状态码" +
      sep +
      "接口名称\r\n5.2" +
      sep +
      "201" +
      sep +
      "文档\r\n";
    assert.equal(result(raw).p95, 5.2);
  }
});

test("处理字段内转义引号、换行、逗号，行号仍可追踪", () => {
  const raw =
    'elapsed,label,success,extra\r\n1,"查,询",true,"审计""记录\n演练"\r\n?,测试,true,无\r\n';
  const r = result(raw);
  assert.deepEqual(r.labels, ["查,询"]);
  assert.deepEqual(
    [r.invalidRows[0].line, r.n, r.invalid, r.total, r.pass],
    [4, 1, 1, 2, false],
  );
});

test("JMeter 业务断言优先，HTTP 200 也可以失败", () => {
  const raw =
    "elapsed,Latency,success,responseCode\n125,100,false,200\n150,110,true,403";
  const r = result(raw);
  assert.deepEqual(
    [r.source, r.p95, r.failed, r.errorPct],
    ["成功标记", 150, 1, 50],
  );
});

test("无断言列时只承认 2xx 或明确的成功标签", () => {
  const raw =
    "duration_ms,status\n1,200\n2,204\n3,302\n4,504\n5,timeout\n6,Non HTTP response code: timeout";
  const r = result(raw);
  assert.deepEqual(
    [r.failed, r.invalid, r.status, r.source],
    [4, 0, "未通过", "响应状态"],
  );
});

test("坏行即使在当前标签之外也要告警，不放行含缺列、负数和空状态的样本", () => {
  const raw =
    "elapsed,success,label\n10,true,T\n,1,A\n1,,B\nNaN,true,C\n-1,0,A\n10,1\n1,1,\n1,n/a,A\n86400001,yes,A";
  const r = result(raw, { label: "T" });
  assert.deepEqual(
    [r.n, r.total, r.invalid, r.invalidRows.length, r.status],
    [1, 9, 8, 5, "待核查"],
  );
});

test("零样本不伪造零延迟，样本量不足时标记待核查", () => {
  const r = result(M.sample(2), { label: "不存在" });
  assert.deepEqual(
    [r.n, r.p95, r.errorPct, r.rps, r.pass, r.status],
    [0, null, null, null, false, "待核查"],
  );
  assert.equal(M.evaluate("elapsed,success\n4000,0").status, "待核查");
});

test("吞吐量用最早开始至最晚结束的墙钟窗口，支持并发、乱序和 ISO 时区", () => {
  const raw =
    "timestamp_ms,duration_ms,success\n2026-01-01T08:00:01+08:00,200,1\n2026-01-01T00:00:00Z,2000,1";
  assert.equal(result(raw).rps, 1);
  for (const t of [
    "",
    "1767225600",
    "2026-02-30T00:00:00Z",
    "2026-01-01 06:00:00",
  ]) {
    const r = result(raw + "\n" + t + ",400,1");
    assert.equal(r.rps, null);
    assert.equal(r.warnings.length, 1);
    assert.equal(r.pass, true);
  }
});

test("不同标签或样本不足不比较，零基线不输出无穷比率", () => {
  const a = result("elapsed,success,label\n0,1,T");
  const diff = result("elapsed,success,label\n120,1,T", {}, a);
  assert.deepEqual(diff.delta, {
    p95: 120,
    p95Pct: null,
    errorPct: 0,
    rps: null,
  });
  const b = result("elapsed,success,label\n10,1,Q", {}, a);
  assert.ok(!b.delta && b.warnings.some((x) => x.includes("集合不同")));
  assert.equal(M.evaluate(M.sample(2), { label: "资料下载" }, a).delta, null);
  assert.equal(
    M.evaluate(M.sample(1), {}, M.evaluate(M.template())).delta,
    null,
  );
});

test("比较时保留阈值变化与接口占比变化提示", () => {
  const raw = "elapsed,success,label\n1,1,A\n1,1,B";
  const r = result(raw + "\n1,1,B", { p95Ms: 9 }, result(raw));
  assert.ok(r.warnings.some((x) => x.includes("阈值不同")));
  assert.ok(r.warnings.some((x) => x.includes("占比变化")));
});

test("整体通过仍标记单接口风险", () => {
  const raw = [
    "elapsed,success,label",
    ...Array(99).fill("1,1,A"),
    "4000,1,B",
  ].join("\n");
  const r = result(raw);
  assert.equal(r.pass, true);
  assert.equal(r.groups[1].status, "未通过");
  assert.ok(r.warnings.some((x) => x.includes("单独核查")));
});

test("拒绝缺表头、歧义单位、无效编码、未闭合引号和非法阈值", () => {
  for (const text of [
    "",
    "\0",
    "elapsed,label\n1,A",
    "elapsed,success",
    "duration,success\n1,1",
    "elapsed,duration_ms,success\n1,1,1",
    'elapsed,success\n"10,1',
    'elapsed,success\n"10"200,1',
  ])
    assert.throws(() => result(text));
  for (const params of [
    { p95Ms: 0 },
    { maxErrorPct: 101 },
    { maxErrorPct: -1 },
    { minSamples: 1.2 },
    { minSamples: "" },
    { maxErrorPct: null },
    { label: 7 },
  ])
    assert.throws(() => result(M.template(), params));
});

test("汇总结果不保留 URL、请求内容或无关原文", () => {
  const raw =
    'elapsed,success,URL,body\n1,1,https://example.invalid/private,"个人信息"';
  const str = JSON.stringify(result(raw));
  assert.ok(!str.includes("example.invalid"));
  assert.ok(!str.includes("个人信息"));
});
