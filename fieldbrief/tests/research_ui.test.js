const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const Sources = require("../metrics.js");
let index = 0;
const ui = vm.runInNewContext(
  fs.readFileSync(require.resolve("../research_ui.js"), "utf8") + "\n;ResearchUI",
  { Sources, uid: () => "doc" + (++index), now: () => "2026-12-16" },
);
function project() {
  return { a: "甲云", b: "乙云", docs: [], cards: [], advice: [] };
}
function example() {
  return {
    topic: "云服务比较", engine: "模拟服务", raw: "报告正文", mode: "竞品比较",
    cards: [
      { title: "甲云说明书", text: "支持部门筛选。", quote: "部门筛选", url: "https://example.org/a", claim: "可筛选", kind: "候选事实" },
      { title: "乙云说明书", text: "支持文件上传。", quote: "隔离权限", url: "https://example.org/b", claim: "权限", kind: "候选事实" },
      { title: "缺失来源", text: "", quote: "无依据", url: "", claim: "无依据", kind: "候选事实" },
    ],
  };
}
test("只保存勾选并有正文的来源，缺引文不能升格为事实，重复接收复用相同证据", () => {
  const p = project(), result = example();
  ui.storeResult(p, result, {use0: "on"});
  assert.equal(p.docs.length, 1);
  assert.equal(p.cards[0].vendor, "甲云");
  assert.equal(p.cards[0].review, "");
  ui.storeResult(p, result, {use0: "on", use1: "on", use2: "on"});
  assert.equal(p.docs.length, 2);
  assert.equal(p.cards.length, 2);
  assert.equal(p.cards[1].kind, "待验证");
  assert.equal(p.studies[0].refs.length, 2);
  assert.equal(p.studies[0].added, 1);
  assert.throws(() => ui.storeResult(p, result, {}), /选择/);
});
test("无密钥主题整理只取当前项目原文，保存时核查来源仍存在", () => {
  const p = project();
  p.docs.push({id: "A", title: "功能", text: "项目支持分部门查询。", ver: 1});
  const j = ui.localStudy(p, "部门查询");
  assert.equal(j.cards.length, 1);
  assert.ok(p.docs[0].text.includes(j.cards[0].quote));
  assert.equal(ui.localStudy(project(), "部门查询").cards.length, 0);
  p.docs[0].text = "不同的内容";
  assert.throws(() => ui.storeResult(p, j, {use0: "on"}, true), /重新检索/);
});
