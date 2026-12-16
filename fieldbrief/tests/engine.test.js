const test = require("node:test"),
  assert = require("node:assert/strict"),
  E = require("../engine.js");
test("引用必须命中原文，须经人工确认", () => {
  const s = E.create();
  assert.equal(E.audit(s.cards)[0].reason, "待人工复核");
  s.cards[0].approved = true;
  assert.equal(E.audit(s.cards)[0].group, "公开事实");
  s.cards[0].quote = "杜撰的引文";
  assert.equal(E.audit(s.cards)[0].reason, "缺有效引文");
});
test("缺材料的预算主张与推断不能升格", () => {
  const s = E.create();
  s.cards.forEach((c) => (c.approved = true));
  assert.deepEqual(
    E.audit(s.cards).map((a) => a.group),
    ["公开事实", "公开事实", "分析推断", "待验证"],
  );
});
test("相同口径不同值，排除过期资料后可重审", () => {
  const s = E.create(2);
  assert.ok(E.audit(s.cards).every((x) => x.conflict));
  assert.match(E.report(s), /比较清单/);
  s.cards[0].excluded = true;
  assert.equal(E.audit(s.cards)[1].reason, "待人工复核");
});
test("去掉链接锚点去重，拒绝脚本与嵌入账号", () => {
  const a = E.create().cards[0];
  assert.equal(
    E.audit([a, { ...a, url: a.url + "#page" }])[1].reason,
    "重复来源",
  );
  for (const url of [
    "data:bad",
    "javascript:alert(1)",
    "https://user:pass@example.org/",
  ])
    assert.equal(E.canonical(url), "");
});
test("检索与模板、SDK 回放包", () => {
  const s = E.create(1);
  assert.ok(E.search(s, "App Service").length);
  assert.match(E.plans(s).join(""), /比较项/);
  const j = require("../examples/sdk-replay.json");
  assert.equal(E.audit(j.cards)[0].reason, "待人工复核");
});
test("没有资料也能生成待调研提纲", () =>
  assert.match(E.report(E.create(3)), /访谈问题/));
