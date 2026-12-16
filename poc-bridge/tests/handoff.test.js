const test = require("node:test");
const assert = require("node:assert/strict");
const Handoff = require("../handoff.js");
const example = require("../examples/fieldbrief-handoff.json");

function packet(revision = 1, patch = {}) {
  return { ...example, items: [{ ...example.items[4], revision, ...patch }] };
}
function project() {
  const [item] = Handoff.read(packet());
  return {
    docs: [],
    rows: [{
      ...item, key: "R01", type: "功能", ver: 1,
      owner: "测试同事", due: "2026-12-23", plan: "再核对引用链接",
      runs: [{ ver: 1, status: "通过", standard: item.standard }],
    }],
    sign: { name: "复核人" },
    advice: ["旧版意见"],
  };
}
const review = (p, input) => Handoff.review(p, Handoff.read(input));

test("旧交接单仍可接收，空编号、重复编号、错误优先级和非法修订号被拒绝", () => {
  assert.equal(Handoff.read(example).filter((r) => r.confirmed).length, 2);
  for (const value of [null, "1", 0, -2, 1.2, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => Handoff.read(packet(value)), /修订号/);
  for (const value of [{ id: " " }, { priority: "可忽略" }, { question: "" }])
    assert.throws(() => Handoff.read(packet(1, value)));
  assert.throws(() => Handoff.read({ ...example, items: [...example.items, example.items[0]] }), /重复/);
});
test("高风险降级显式列出优先级，默认不选，预览不改原项目", () => {
  const p = project(), before = structuredClone(p);
  const [c] = review(p, packet(2, { priority: "建议" }));
  assert.deepEqual(c.differences, ["priority"]);
  assert.ok(c.downgrade && !c.checked);
  assert.deepEqual(p, before);
  Handoff.apply(p, [c]);
  const r = p.rows[0];
  assert.equal(r.ver, 2);
  assert.equal(r.priority, "建议");
  assert.equal(r.confirmed, "");
  for (const key of ["runs", "owner", "due", "plan"])
    assert.deepEqual(r[key], before.rows[0][key]);
  assert.equal(p.sign, null);
  assert.deepEqual(p.advice, []);
});
test("只更新关联访谈，未出现的条目不删除，重传相同修订不影响本地更改", () => {
  const p = project();
  const incoming = packet(2, { standard: "仅限授权账号", by: "模拟客户第二次确认" });
  incoming.items.push(example.items[1]);
  Handoff.apply(p, review(p, incoming), (next) => ({ ...next, ver: 1, runs: [] }));
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0].confirmed, "模拟客户第二次确认");
  p.rows[0].standard = "本地细化标准";
  assert.deepEqual(review(p, incoming), []);
  const [c] = review(p, packet(3, { answer: "再次调整" }));
  assert.equal(c.checked, false);
  assert.deepEqual(c.local, ["standard"]);
  assert.ok(c.differences.includes("standard"));
  Handoff.apply(p, [c]);
  assert.equal(p.rows[1].qid, "Q02");
  assert.equal(p.rows[0].confirmed, "");
});
test("旧单、同号异文和无编号变更不可覆盖较新访谈，冲突行不阻止其他行核对", () => {
  const p = project();
  Handoff.apply(p, review(p, packet(2, { standard: "新标准" })));
  const saved = structuredClone(p);
  for (const [incoming, reason] of [
    [packet(1), /旧版交接/],
    [packet(2), /同一修订号/],
    [{ ...example, items: [example.items[4]] }, /缺少修订号/],
  ]) {
    incoming.items.push(example.items[0]);
    const changes = review(p, incoming);
    assert.match(changes[0].conflict, reason);
    assert.ok(changes[1].checked);
    assert.throws(() => Handoff.apply(p, changes), /版本冲突/);
    assert.deepEqual(p, saved);
  }
});
test("原值恢复后仅推进访谈修订号，不覆盖本地内容或错误复用中间版本", () => {
  const p = project();
  p.rows[0].standard = "本地细化";
  const changes = review(p, packet(3));
  assert.equal(changes[0].stampOnly, true);
  Handoff.apply(p, changes);
  assert.equal(p.rows[0].ver, 1);
  assert.equal(p.rows[0].standard, "本地细化");
  assert.match(review(p, packet(2, { standard: "已撤回的提议" }))[0].conflict, /旧版/);
});
test("仅改出处需人工勾选，负责人或日期变化不覆盖测试团队安排", () => {
  const p = project();
  assert.deepEqual(review(p, packet(1, { owner: "新负责人", due: "2026-12-28" })), []);
  const [c] = review(p, packet(1, { ref: "修订后的出处" }));
  assert.deepEqual(c.differences, ["source"]);
  assert.equal(c.checked, false);
});
test("已停用或缺失的条款不会因交接恢复确认", () => {
  for (const docs of [[], [{ id: "D1", active: false }]]) {
    const p = project();
    p.docs = docs;
    Object.assign(p.rows[0], { basis: "D1", confirmed: "" });
    const [c] = review(p, packet(2, { by: "新版纪要" }));
    assert.ok(!c.checked);
    Handoff.apply(p, [c]);
    assert.equal(p.rows[0].confirmed, "");
    assert.match(p.rows[0].reviewNote, /条款/);
  }
});
test("数值评测接收新标准后必须复核，原计算门槛保持", () => {
  const p = project(), r = p.rows[0];
  Object.assign(r, { type: "检索", rankGate: { minHitPct: 90 } });
  Handoff.apply(p, review(p, packet(2, { standard: "命中率 ≥ 98%", by: "新会议" })));
  assert.equal(r.rankGate.minHitPct, 90);
  assert.equal(r.confirmed, "");
  assert.match(r.reviewNote, /门槛/);
});
test("未填出处的旧版尾空格与换行转换不产生虚假变更或本地冲突", () => {
  const p = project(), r = p.rows[0];
  const [current] = Handoff.read(packet(1, { ref: "" }));
  assert.ok(!current.source.endsWith(" "));
  Object.assign(r, current);
  r.imported.source += " ";
  r.standard = "第一行\n第二行";
  r.imported.standard = "第一行\r\n第二行";
  assert.deepEqual(review(p, packet(1, { ref: "", standard: r.standard })), []);
  const [c] = review(p, packet(2, { ref: "", standard: "修改内容" }));
  assert.deepEqual(c.local, []);
  assert.equal(c.checked, true);
});

test("新版验证方法随交接传递，旧单缺少方法不产生虚假差异", () => {
  const p = project(), r = p.rows[0];
  delete r.method;
  delete r.imported.method;
  assert.deepEqual(review(p, packet()), []);
  assert.throws(() => Handoff.read(packet(2, { method: 9 })));
  const changes = review(p, packet(2, { method: "用代理商和内部员工两组账号验证。" }));
  assert.deepEqual(changes[0].differences, ["method"]);
  Handoff.apply(p, changes);
  assert.equal(r.method, "用代理商和内部员工两组账号验证。");
  assert.equal(r.confirmed, "");
  assert.equal(r.ver, 2);
  assert.equal(r.runs[0].ver, 1);
});
