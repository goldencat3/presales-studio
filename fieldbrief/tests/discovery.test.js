const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../discovery.js");

const project = () => {
  const base = {
    id:"Q01", revision:1, state:"需追问", priority:"必须",
    question:"云海物流怎样验收设备甲？", standard:"查询须在 3 秒内完成。",
    method:"由王青提供 50 份样本，记录耗时至 100ms", followup:"内部备注",
    answer:"访谈内部原话", ref:"绝密文件名", by:"", owner:"联系人",
  };
  return {
    id:"独立项目编号", name:"保密项目", client:"云海物流", owner:"王青",
    questions:[base, {...base,id:"Q02",revision:3,state:"已确认",by:"确认人身份"}],
  };
};
const tsv = rows => rows.map(row => row.join("\t")).join("\n");
const feedback = (p) => {
  const book = D.clientSheet(p,false,D.clientRows(p,false,"设备甲"));
  book.rows[1][6] = "王青 13911112222 建议调整";
  book.rows[1][7] = "要求 2 秒内完成";
  return book.rows;
};

test("常规联系方式、凭据和指定术语脱敏，保留性能指标和通用角色", () => {
  const p = project();
  const marked = D.redact(
    "云海物流 王青 A+B [客户区] 139-1234-5678 +86 18812345678 010-12345678 a.b+p@a.com " +
    "token=secret sk-123abcdef 192.168.11.1 11010519491231002X https://example.org/u/abc。响应≤3秒，命中率95.5%",
    p,"A+B、[客户区]");
  assert.doesNotMatch(marked,/云海|王青|A\+B|客户区|123|@|secret|192|002X|example/);
  assert.match(marked,/响应≤3秒，命中率95.5%/);
  for (const owner of ["客户","项目负责人","模拟客户","王"]) {
    const sentence = owner + "提供有效样本 50 个，P95 ≤ 1.25 秒";
    assert.equal(D.redact(sentence,{owner,client:owner}), sentence);
  }
});

test("访谈提纲有流程、授权和验收问题，内部摘要与空白表分开", () => {
  const d = {version:1,notes:{trigger:"服务请求",access:"不可外发"},steps:[
    {actor:"销售",input:"工单",work:"查询",output:"交售后",exception:"转人工"},
  ]};
  D.validate({});
  D.validate({discovery:d});
  const [guide,flow] = D.visitSheets(d);
  assert.deepEqual(flow.rows[1],[1,"销售","工单","查询","交售后","转人工"]);
  assert.match(tsv(guide.rows),/验收方法/);
  assert.match(tsv(guide.rows),/访谈授权/);
  assert.match(tsv(guide.rows),/不可外发/);
  assert.doesNotMatch(JSON.stringify(D.visitSheets()),/不可外发|服务请求|交售后/);
  for (const invalid of [null,{...d,notes:{secret:"不允许"}},{...d,steps:Array(41).fill({})},
    {...d,notes:{trigger:"A".repeat(2001)}},{...d,steps:[{actor:{}}]}]) {
    assert.throws(()=>D.validate({discovery:invalid}),/拜访记录/);
  }
});

test("客户版按确认状态筛选，用白名单列并保留编号、版本、验收标准和方法", () => {
  const p = project();
  p.discovery = {notes:{trigger:"内部摘要"}};
  const draft = D.clientSheet(p,false,D.clientRows(p,false,"设备甲"));
  assert.equal(draft.name,"需求澄清表");
  assert.equal(draft.rows.length,2);
  assert.deepEqual(draft.rows[1].slice(0,2),["Q01",1]);
  assert.deepEqual(draft.rows[1].slice(6,8),["",""]);
  const final = D.clientSheet(p,true,D.clientRows(p,true,"设备甲"));
  assert.equal(final.name,"需求验收表");
  assert.equal(final.rows.length,2);
  assert.deepEqual(final.rows[1].slice(0,2),["Q02",3]);
  assert.equal(final.rows[1][3],p.questions[1].standard);
  assert.match(final.rows[1][4],/50 份样本/);
  assert.match(final.rows[1][6],/待验证/);
  assert.doesNotMatch(JSON.stringify([draft,final]),/云海物流|王青|设备甲|内部|绝密|确认人身份|独立项目|保密项目|联系人/);
  p.questions[1].by = "  ";
  assert.equal(D.clientRows(p,true).length,0);
  assert.throws(()=>D.clientSheet(p,true,[]),/勾选/);
});

test("自定义脱敏后可回填，解析本身不改记录或确认客户意见", () => {
  const p = project(), before = structuredClone(p);
  const rows = feedback(p);
  const result = D.parseFeedback(p,tsv(rows));
  assert.equal(result.length,1);
  assert.equal(result[0].id,"Q01");
  assert.equal(result[0].rev,1);
  assert.match(result[0].answer,/建议调整/);
  assert.doesNotMatch(result[0].answer,/王青|139/);
  assert.equal(result[0].proposed,"要求 2 秒内完成");
  assert.deepEqual(p,before);
});

test("错项目、旧版本、重复、错列、遗漏反馈、越权修改均阻止导入", () => {
  const p = project(), rows = feedback(p);
  const text = tsv(rows);
  assert.throws(()=>D.parseFeedback({...p,id:"另一项目"},text),/项目/);
  assert.throws(()=>D.parseFeedback({...p,demo:true},text),/表头/);
  assert.throws(()=>D.parseFeedback(p,tsv([...rows,rows[1]])),/重复/);
  assert.throws(()=>D.parseFeedback(p,text.replace("3 秒","4 秒")),/只读/);
  assert.throws(()=>D.parseFeedback(p,text.replace("建议调整","x\ty")),/增删列/);
  assert.throws(()=>D.parseFeedback(p,text.replace(rows[1][6],"")),/G 列/);
  assert.throws(()=>D.parseFeedback(p,tsv(D.clientSheet(p,false,D.clientRows(p,false)).rows)),/未找到/);
  p.questions[0].revision++;
  assert.throws(()=>D.parseFeedback(p,text),/版本/);
  Object.assign(p.questions[0],{state:"已确认",by:"收件人",revision:1});
  assert.throws(()=>D.parseFeedback(p,text),/确认状态/);
});
