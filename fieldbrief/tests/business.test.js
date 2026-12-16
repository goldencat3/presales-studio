const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { app } = vm.runInNewContext(
  fs.readFileSync(require.resolve("../business.js"), "utf8") +
    "\n;({app:Field})",
  {
    Sources: require("../metrics.js"),
    Corpus: require("../corpus.js"),
    day: () => "2026-12-16",
    uid: () => "trial-demo",
    money: (n) => String(n),
    pct: (n, d) => (d ? Math.round((n * 100) / d) : 0),
  },
);
test("来源快照均能定位逐字短引文", () => {
  const p = app.seed()[0];
  assert.equal(p.cards.length, 10);
  assert.ok(app.audit(p).every((o) => o.exact));
  assert.equal(app.audit(p).filter((o) => o.ok).length, 7);
});
test("无依据不能打分，必须项优先，未知不按满分计入下界", () => {
  const p = app.seed()[0];
  const s = app.score(p, 0);
  assert.equal(s.lo, 25);
  assert.equal(s.hi, 100);
  assert.equal(s.state, "必须项待验证");
  p.docs[0].text = "该条证据已更新";
  assert.equal(app.score(p, 0).lo, 0);
  p.cards[8].review = "审核";
  p.cards[8].note = "核对原始来源";
  p.tests[4].scores[0] = { rating: "不满足", ref: 8, evidence: "仅用于演练" };
  assert.equal(app.score(p, 0).state, "必须项未满足");
});
test("相同口径冲突时两条都暂停核实", () => {
  const p = app.seed()[0];
  p.cards.push({ ...p.cards[0], value: "另一口径", claim: "第二份资料" });
  assert.equal(app.audit(p)[0].reason, "资料冲突");
  assert.equal(app.audit(p).at(-1).reason, "资料冲突");
  p.cards.at(-1).excluded = true;
  assert.equal(app.audit(p)[0].ok, true);
});
test("交接单只携带访谈与出处，不携带全文库或成本估计", () => {
  const j = app.packet(app.seed()[0]);
  assert.equal(j.items.length, 5);
  assert.equal(j.items.filter((q) => q.state === "已确认").length, 2);
  assert.match(j.items[0].ref, /help.aliyun.com/);
  assert.ok(!j.docs && !j.costs);
});
test("成本随用量及服务周期变化", () => {
  const p = app.seed()[0];
  assert.equal(app.cost(p, 0), 18000 + 12 * (3600 + 60000 * 0.035 + 16 * 150));
  assert.ok(app.cost(p, 1, 120000) > app.cost(p, 1));
});
test("同一厂商的混合检索资料不能证明权限隔离", () => {
  const p = app.seed()[0];
  p.tests[4].scores[0] = { rating: "满足", ref: 0, evidence: "跨维度引用" };
  assert.equal(app.score(p, 0).cells[4], "待验证");
});
test("恢复校验拒绝缺少成本配置的工作区", () => {
  const p = app.seed()[0];
  app.validate(p);
  delete p.costs;
  assert.throws(() => app.validate(p), /工作区/);
});

// 走页面实际的保存回调，替代 DOM 和持久化以便离线复现多次访谈。
function interviews() {
  const p = app.seed()[0];
  let save, body, feedback;
  const form = {},
    preview = {};
  const empty = () => "";
  const editor = vm.runInNewContext(
    fs.readFileSync(require.resolve("../business.js"), "utf8") + "\n;Field",
    {
      day: () => "2026-12-16",
      now: () => "2026-12-16T04:05:06.000Z",
      who: () => "模拟售前",
      $: (key) => (key === "#dialogform" ? form : preview),
      input: empty,
      opt: empty,
      columns: empty,
      note: (text) => text,
      h: (text) => text,
      modal: (_, html, label, fn) => {
        body = html;
        save = fn;
      },
      change: (message, fn) => {
        feedback = message;
        fn(p);
        app.validate(p);
      },
    },
  );
  function open(i) {
    editor.act("question", String(i), null, null, p);
    return body;
  }
  function edit(i, changes) {
    open(i);
    const values = { ...p.questions[i], ...changes };
    if (p.questions[i]?.state === "已确认") {
      form.elements = { namedItem: (key) => ({ value: values[key] }) };
      form.oninput();
    }
    save(values);
    return feedback;
  }
  return { p, open, edit, preview };
}

test("已确认的问题、答复、标准或优先级变动时，旧确认仅留在历史中", () => {
  for (const changes of [
    { question: "能否识别口语化描述？" },
    { answer: "仅检索当前产品线。" },
    { standard: "命中率至少 98%。" },
    { priority: "建议" },
    { state: "待访谈" },
    { by: "" },
  ]) {
    const { p, open, edit, preview } = interviews();
    const original = p.questions[0];
    const message = edit(0, changes);
    const q = p.questions[0];
    assert.equal(preview.hidden, false);
    assert.match(message, /Q01 · 第 2 版 · 需追问/);
    assert.equal(q.state, "需追问");
    assert.equal(q.by, "");
    assert.equal(q.revision, 2);
    assert.equal(q.history.length, 1);
    assert.equal(q.history[0].revision, 1);
    assert.equal(q.history[0].standard, original.standard);
    assert.equal(q.history[0].by, original.by);
    assert.equal(q.history[0].operator, "模拟售前");
    assert.equal(q.history[0].at, "2026-12-16T04:05:06.000Z");
    assert.match(open(0), /修订历史 · 1 次/);
    assert.match(open(0), /模拟售前/);
    assert.equal(app.packet(p).items[0].by, "");
    assert.equal(app.packet(p).items[4].revision, 1);
  }
});

test("可同时提交新确认，或追问后再确认，修订号按问题独立递增", () => {
  const { p, edit, preview } = interviews();
  edit(0, { standard: "改为前 3 条", by: "模拟主管 · 复核纪要 02" });
  assert.equal(preview.hidden, true);
  assert.equal(p.questions[0].state, "已确认");
  assert.equal(p.questions[0].revision, 2);
  assert.equal(p.questions[0].protocol, "manual");
  edit(0, { answer: "只返回已授权文档" });
  assert.throws(() => edit(0, { state: "已确认" }), /需要客户原话/);
  edit(0, { state: "已确认", by: "模拟主管 · 复核纪要 03" });
  edit(0, { by: "模拟主管 · 补充纪要 04" });
  edit(1, { state: "需追问" });
  assert.equal(p.questions[0].revision, 5);
  assert.equal(p.questions[1].revision, 2);
  assert.equal(p.questions[0].history.length, 4);
  assert.ok(p.questions[0].history.every((old) => !("history" in old)));
  assert.match(app.report(p), /Q01 · 第 5 版 · 必须 · 已确认/);
  const rows = app.sheets(p).find((s) => s.name === "访谈清单").rows;
  assert.equal(rows[1][rows[0].indexOf("修订号")], 5);
  assert.ok(rows.every((r) => r.length === rows[0].length));
});

test("负责人、排期、出处和重复保存不消耗修订号，旧工作区按第 1 版处理", () => {
  const { p, edit, preview } = interviews();
  delete p.questions[0].revision;
  delete p.questions[0].ref;
  app.validate(p);
  assert.equal(app.packet(p).items[0].revision, 1);
  assert.equal(app.packet(p).items[0].ref, "");
  edit(0, { owner: "李工", due: "2026-12-30", ref: "S2" });
  edit(0, {});
  assert.equal(preview.hidden, true);
  const q = p.questions[0];
  assert.equal(q.revision, 1);
  assert.equal(q.history.length, 0);
  assert.equal(q.state, "已确认");
  assert.equal(q.protocol, "retrieval-v1");
  assert.match(app.packet(p).items[0].ref, /learn.microsoft.com/);
  edit("new", { question: "验收环境？", state: "待访谈" });
  assert.equal(p.questions.at(-1).revision, 1);
  assert.equal(p.questions.at(-1).id, "Q06");
});

test("交接单白名单排除修订历史、操作人和内部备注", () => {
  const { p, edit } = interviews();
  p.questions[0].by = "仅在旧会议记录里可见";
  edit(0, { standard: "变更后的验收条件" });
  p.questions[0].internal = "内部备注";
  const packet = app.packet(p);
  assert.equal(packet.type, "fieldbrief-handoff-2");
  assert.equal(packet.items[0].revision, 2);
  assert.doesNotMatch(
    JSON.stringify(packet),
    /旧会议记录|模拟售前|内部备注|history/,
  );
  assert.doesNotMatch(app.report(p), /旧会议记录/);
  assert.doesNotMatch(JSON.stringify(app.sheets(p)), /旧会议记录/);
});

test("恢复时拒绝无效修订号、重复编号和错位历史", () => {
  for (const revision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "2", null]) {
    const p = app.seed()[0];
    p.questions[0].revision = revision;
    assert.throws(() => app.validate(p), /修订记录/);
  }
  const { p, edit } = interviews();
  edit(0, { standard: "新版" });
  p.questions[0].history[0].revision = 2;
  assert.throws(() => app.validate(p), /修订记录/);
  p.questions[0].history[0].revision = 1;
  p.questions[1].id = "Q01";
  assert.throws(() => app.validate(p), /编号重复/);
});

test("访谈方法进入验收表及交接，内部追问仅留在工作底稿", () => {
  const { p, edit, preview } = interviews();
  edit(0, { method: "用两组账号逐题核查引用。", followup: "内部追问记录" });
  assert.equal(p.questions[0].state, "需追问");
  assert.equal(preview.hidden, false);
  edit(0, { state: "已确认", by: "复核会议 2" });
  edit(0, { followup: "仅更新内部追问记录" });
  assert.equal(p.questions[0].state, "已确认");
  const item = app.packet(p).items[0];
  assert.equal(item.method, "用两组账号逐题核查引用。");
  assert.equal("followup" in item, false);
  const sheet = app.sheets(p).find(s => s.name === "需求验收表");
  assert.ok(sheet.rows[1].includes("仅更新内部追问记录"));
  assert.ok(sheet.rows[1].includes(item.method));
  p.questions[0].method = { fake: true };
  assert.throws(() => app.validate(p));
});
