const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const POC = require("../engine.js");

// 仅加载通用 UI 渲染函数和局部状态，避免在 Node 中启动浏览器事件循环。
const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");
const { app, page } = vm.runInNewContext(
  read("business.js") + "\n" + read("studio.js").split("function toast(")[0] +
    "\ndb={log:[]}; app=Bridge; ({app, page:(p,t,x='')=>{filter=x;tab=t;return app.view(t,p)}})",
  {
    ICONS: {},
    document: { body: { dataset: {} } },
    crypto: require("node:crypto").webcrypto,
    Team: { user: { name: "演练" } },
    Metrics: require("../metrics.js"),
    Ranking: require("../ranking.js"),
    Handoff: require("../handoff.js"),
    POC,
    renderLog: () => "",
  },
);
test("只在执行与复测分派任务，保留问题页旧入口", () => {
  const p = app.seed()[0];
  const count = html => (html.match(/data-a="plan:/g) || []).length;
  assert.equal(app.nav.filter(([id]) => id === "issues" || id === "execute").length, 1);
  assert.equal(page(p, "issues"), page(p, "execute"));
  assert.equal(count(page(p, "home")), 0);
  assert.equal(count(page(p, "req")), 0);
  assert.equal(count(page(p, "execute")), 4);
  assert.equal(count(page(p, "execute", "待澄清")), 1);
  assert.equal(count(page(p, "execute", "待验证")), 1);
  assert.equal(count(page(p, "execute", "未通过")), 2);
  assert.match(page(p, "home"), /data-a="test:0"/);
  assert.doesNotMatch(page(p, "execute", "通过"), /R01/);
  app.record(p.rows[0], { status: "通过", evidence: "T01", observed: "全部达标" });
  assert.match(page(p, "home"), /data-a="test:2"/);
  assert.equal(count(page(p, "execute", "未通过")), 1);
  assert.match(page(p, "execute", "通过"), /R01/);
  assert.doesNotMatch(page(p, "execute"), /R01/);
});
test("速度和搜索测试说明如何准备数据、如何计分以及测试边界", () => {
  const p = app.seed()[0];
  const lab = page(p, "lab"), rank = page(p, "rank");
  assert.match(lab, /JMeter.*每行.*耗时.*是否成功/);
  assert.match(rank, /前 5 条.*第 6 条.*90%/);
  assert.match(rank, /AI 回答.*另外验证/);
  assert.doesNotMatch(lab + rank, /压测文件|前 K 位/);
  const r = p.rows[1];
  r.type = "检索";
  r.rankGate = { k: 5, minSamples: 20, minHitPct: 90 };
  r.standard = "前 3 条命中率至少 90%";
  assert.equal(app.status(r), "待澄清");
});
test("Azure 核对默认收起，导入异常后展示人工核查入口", () => {
  const p = app.seed()[0];
  assert.match(page(p, "kb"), /id="azureCheck">/);
  p.tools = POC.tools("持续超时");
  const html = page(p, "kb");
  assert.match(html, /id="azureCheck" open>/);
  assert.match(html, /data-a="verifyTools"/);
  assert.match(html, /实际下载权限仍需用测试账号验证/);
});
test("旧版回填表可以导入，篡改原判定标准仍拒绝", () => {
  const p = app.seed()[0], r = p.rows[0];
  const rows = app.executionBook(p, [r])[1].rows;
  rows[2][2] = "计算门槛";
  rows[2][3] = "P95 ≤ 3000 ms · 错误率 ≤ 1% · n ≥ 100";
  rows[3][1] = "在授权环境按约定负载发压。每次请求一行，接口范围为「审计查询」，至少 100 条。保留失败和超时请求。";
  rows[3][3] = "提供毫秒耗时、接口名称、是否成功（是或否）及原始压测记录。时间戳可选，单位为毫秒。";
  rows[5][1] = "环境A";
  rows[5][3] = "记录1";
  rows.push(["1767225600000", "审计查询", "120", "是"]);
  const text = () => rows.map(row => row.join("\t")).join("\n");
  assert.match(app.readResult(p, r, text()).csv, /120/);
  rows[2][3] = "P95 ≤ 4000 ms";
  assert.throws(() => app.readResult(p, r, text()), /条件/);
});
