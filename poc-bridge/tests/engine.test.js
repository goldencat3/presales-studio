const test = require("node:test"),
  assert = require("node:assert/strict"),
  E = require("../engine.js");
const cases = require("../examples/cases.json");
for (const [id, scene, text, topics, flag] of cases)
  test(id + " " + text, () => {
    const s = E.create(scene);
    s.input = text;
    s.rows = E.analyze(s);
    assert.deepEqual(
      s.rows.map((r) => r.topic),
      topics.split("/"),
    );
    const r = s.rows[0];
    if (flag === "冲突") assert.equal(E.reason(r), "多份依据待裁决");
    if (flag === "澄清") assert.equal(E.reason(r), "待澄清");
    if (flag === "缺失") assert.equal(E.reason(r), "缺少依据");
    if (flag === "超时")
      assert.equal(
        E.tools(s.policy).filter((t) => t.state === "超时").length,
        2,
      );
    if (flag === "重试")
      assert.deepEqual(
        E.tools("重试成功").map((t) => t.state),
        ["完成", "超时", "完成", "完成"],
      );
    if (flag === "现场") assert.equal(E.tools(s.policy)[0].state, "待人工");
    assert.equal(E.ready(s), false);
  });
test("审核与通过不同，停用引用使签核失效", () => {
  const s = E.create();
  s.rows = E.analyze(s);
  s.reviewer = "审核员";
  assert.equal(s.rows.length, 3);
  assert.equal(s.rows[1].limits, "7 天、3 秒");
  assert.equal(s.rows[0].sourceId, "K01");
  for (const r of s.rows) {
    r.status = "通过";
    r.note = "模拟核对";
  }
  s.rows[0].status = "未通过";
  assert.equal(E.ready(s), true);
  s.approved = "演练";
  assert.match(E.report(s), /存在未通过项/);
  s.docs[0].active = false;
  assert.equal(E.ready(s), false);
  assert.match(E.report(s), /草稿/);
});
test("不跨场景引用，未澄清不可签核", () => {
  const s = E.create(1);
  s.rows = E.analyze(s);
  s.reviewer = "审核人";
  const r = s.rows[0];
  r.note = "演练";
  r.status = "通过";
  assert.equal(E.ready(s), false);
  assert.deepEqual(E.retrieve(r, s.docs, "设备选型"), []);
  r.clarified = "最近7天，3秒内返回";
  assert.equal(E.ready(s), true);
});

test("超时需要接管，成功重试无需接管", () => {
  const s = E.create(3);
  s.rows = E.analyze(s);
  s.reviewer = "演练";
  s.tools = E.tools(s.policy);
  s.rows[0].status = "未通过";
  s.rows[0].note = "无权访问";
  assert.equal(E.ready(s), false);
  s.handoff = "架构师人工复核失败，工单 010";
  assert.equal(E.ready(s), true);
  s.tools = E.tools("重试成功");
  assert.equal(E.needsHandoff(s), false);
});
