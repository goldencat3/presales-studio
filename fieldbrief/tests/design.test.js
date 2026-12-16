const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const Catalog = require("../catalog.js");
const source = name => fs.readFileSync(require.resolve("../" + name + ".js"),"utf8");
const {Field, Design:D} = vm.runInNewContext(
  source("design") + "\n" + source("business") + "\n;({Field, Design})",
  {Catalog, Solutions:require("../solutions.js"), Discovery:require("../discovery.js"),
    Corpus:require("../corpus.js"), Sources:require("../metrics.js"), day:()=>"2026-12-16",uid:()=>"demo"});
const demo = () => Field.seed()[0];
const sent = p => JSON.stringify(D.materials(p));

test("方案只使用有效确认版，模型输入和交接不携带原话、客户名与内部注释", () => {
  const p = demo();
  p.questions[0].question += p.client + p.owner + " 13566667777";
  p.questions[0].method = "核实 " + p.client + " 的测试集";
  p.questions[0].followup = "不能公开";
  p.noExternal = true;
  D.adopt(p,D.generate(p));
  const packet = D.packet(p,0);
  assert.equal(packet.noExternal,true);
  assert.equal(packet.items.map(q=>q.id).join(),"Q01,Q05");
  assert.equal(packet.items[0].protocol,"retrieval-v1");
  for (const secret of [p.client,p.owner,"13566667777","不能公开",p.questions[0].answer,p.questions[4].by,"Q02"])
    assert.ok(!(sent(p) + JSON.stringify(packet)).includes(secret),secret);
  p.questions[4].by = "";
  assert.equal(D.requirements(p).length,1);
  assert.throws(()=>D.packet(p,0),/重新生成/);
});

test("AI 提案按编号对齐，忽略模型分数，必须项缺口独立显示，保留不匹配项分母", () => {
  const p = demo(), a = D.generate(p,1)[0];
  a.rows.reverse();
  a.items = ["BL-BASE"];
  a.score = 100;
  const plans = D.fromAI(p,JSON.stringify({plans:[a]}),sent(p),1);
  assert.equal(plans[0].rows[0].qid,"Q01");
  assert.equal(plans[0].score,undefined);
  assert.equal(D.evaluate(p,plans[0]).score,45.5);
  D.adopt(p,plans);
  assert.match(D.packet(p,0).solution.items[1].risks,/未列出/);
  p.designMap = [{qid:"Q05",revision:1,field:"",weight:75}];
  assert.equal(D.evaluate(p,plans[0]).score,25);
  assert.ok(!D.current(p));
  D.validate(p);
});

test("AI 多选、未知组件、缺依赖、跨线、重复和遗漏需求均不能写入项目", () => {
  const p = demo(), plans = D.generate(p);
  const parse = (plans,body=sent(p),n=2)=>D.fromAI(p,JSON.stringify({plans}),body,n);
  assert.throws(()=>parse(plans,sent(p),1));
  assert.throws(()=>parse([plans[0],plans[0]]));
  for (const items of [["BL-IMPL"],["BL-BASE","AZ-BASE"],["其它产品"],["BL-BASE","BL-BASE"]])
    assert.throws(()=>parse([{...plans[0],items}]));
  const altered = D.materials(p);
  altered.catalog = altered.catalog.filter(row => row.id !== plans[0].items[0]);
  assert.throws(()=>parse(plans,JSON.stringify(altered)),/发送范围/);
  const row = plans[0].rows[0];
  for (const rows of [[row],[row,row],[row,{...row,qid:"伪造编号"}]]) assert.throws(()=>parse([{...plans[0],rows}]));
  assert.ok(!p.design);
});

test("修改需求修订号或组件边界后不能沿用原版，重算不改动正式评分", () => {
  const p = demo(), scores=JSON.stringify(p.tests);
  p.catalog=Catalog.demo();
  D.adopt(p,D.generate(p));
  const old = D.packet(p,0);
  assert.notEqual(old.id,D.packet(p,1).id);
  p.catalog[0].boundary = "不含实施";
  assert.throws(()=>D.packet(p,0));
  D.adopt(p,D.generate(p));
  assert.equal(D.packet(p,0).id,old.id);
  assert.equal(D.packet(p,0).solution.version,2);
  assert.equal(JSON.stringify(p.tests),scores);
  ++p.questions[4].revision;
  assert.ok(!D.current(p));
  assert.throws(()=>D.packet(p,0));
  D.validate(p);
  p.designMap=[{qid:"Q01",revision:1,weight:-1,field:""}];
  assert.throws(()=>D.validate(p));
});
