const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const Handoff = require("../handoff.js");

function packet(version = 1) {
  const items = ["权限同步", "知识检索", "工单联动"].map((question,i)=>({
    id:"Q"+i, question, answer:question, by:"已记录确认", priority:i === 2 ? "建议" : "必须",
    state:"已确认", revision:1, standard:question + "无遗漏", method:"抽查" + question + "样本",
  }));
  return {
    type:"fieldbrief-handoff-2", id:"project-design-A", owner:"售前负责人", client:"客户项目",
    name:"客服平台 · 验证", noExternal:true, items,
    solution:{
      id:"A", version, name:"客服平台", components:["门户", "搜索服务"], summary:"内部全量背景",
      items:items.map(q=>({qid:q.id, approach:q.question + "配置流程", risks:"内部风险 " + q.id})).reverse(),
    },
  };
}

// 直接使用工作台渲染和交接逻辑。只替代数据库提交，以及需要真实 DOM 的弹窗。
function fixture() {
  const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");
  const studio = read("studio.js");
  const source = ["business.js","briefing.js","delivery.js","report_ui.js"].map(read).join("\n");
  return vm.runInNewContext(source + "\n" + studio.split("function toast(")[0] + "\n" +
    studio.slice(studio.indexOf("const commonProject"),studio.indexOf("function validated")) + `
    app = Bridge; db = {projects:[],log:[]};
    let dialog;
    function modal(title, body, text, submit) {dialog = {title,body,submit};}
    function change(label, action, target, pos) {
      const draft = structuredClone(db);
      action(draft.projects[index],draft);
      app.validate(draft.projects[pos]);
      db = draft;
      index = pos;
      go(target);
    }
    function addProject(project, label, target) {
      change(label, (_,d)=>d.projects.push(project), target, db.projects.length);
    }
    function go(page) {tab=page;filter="";}
    function receive(j) {
      dialog = null;
      app.handoff(j);
      if (dialog) dialog.submit({name:j.name,client:j.client,owner:j.owner});
      return proj();
    }
    ({app,receive,proj,dialog:()=>dialog,projects:()=>db.projects,tab:()=>tab,ReportUI,Delivery,Briefing})
    `, {
      ICONS:{}, document:{body:{dataset:{}}}, Blob, structuredClone,
      crypto:require("node:crypto").webcrypto, Team:{user:{name:"验证人"}},
      OfficeIO:require("../fileio.js"), Handoff, Metrics:require("../metrics.js"),
      POC:require("../engine.js"), toast:()=>{}, renderLog:()=>"",
    });
}

test("方案交接只接收已经确认且一一对应的需求，拒绝错配、重复、空实施说明与无效版本", () => {
  const j = packet();
  assert.equal(Handoff.read(j).length,3);
  for (const mutate of [
    v=>v.solution.items.pop(), v=>v.solution.items[0].qid="Q1", v=>v.solution.items[0].qid="Q7",
    v=>v.solution.items[0].approach="  ", v=>v.solution.items[1].risks=null, v=>v.solution.version=0,
    v=>v.solution.components=[], v=>v.solution.components[0]="A".repeat(257), v=>v.items[1].by="",
    v=>v.items[0].state="待确认", v=>v.noExternal="true",
  ]) {
    const v = structuredClone(j);
    mutate(v);
    assert.throws(()=>Handoff.read(v));
  }
});

test("新建验证项目默认限制外部 AI，演练保持原样，普通交接同步更严格的设置", () => {
  const f = fixture();
  assert.ok(!f.app.seed()[0].noExternal);
  f.app.act("new",null,null,null,{rows:[]});
  assert.match(f.dialog().body,/默认限制外部 AI/);
  f.dialog().submit({name:"验证",owner:"售前",client:"内部"});
  assert.equal(f.proj().noExternal,true);
  const j = packet();
  delete j.solution;
  delete j.noExternal;
  assert.equal(f.receive(j).noExternal,false);
  j.noExternal = true;
  assert.equal(f.receive(j).noExternal,true);
  j.noExternal = false;
  assert.equal(f.receive(j).noExternal,true);
  assert.equal(f.projects().length,2);
});

test("同版保留执行历史，拒绝同版内容漂移和旧版回退，新版不沿用原项目实测记录及回填表", () => {
  const f = fixture(), j = packet();
  const p = f.receive(j);
  assert.equal(f.tab(),"execute");
  assert.equal(p.noExternal,true);
  assert.match(f.dialog().body,/客服平台 · 方案 v1/);
  const book = f.app.executionBook(p)[1].rows;
  f.app.record(p.rows[0],{status:"通过",observed:"同步成功",evidence:"内部证据"});
  assert.equal(f.receive(j).rows[0].runs.length,1);
  assert.equal(f.projects().length,1);
  const changed = packet();
  changed.solution.items[0].approach = "改为其他方式";
  assert.throws(()=>f.receive(changed),/同版/);
  const mismatch = packet();
  delete mismatch.solution;
  assert.throws(()=>f.receive(mismatch),/其他方案/);
  const different = packet();
  different.items[1].standard="改用其他条件";
  assert.throws(()=>f.receive(different),/同版/);
  const v2 = f.receive(packet(2));
  assert.notEqual(v2.id,p.id);
  assert.equal(f.projects().length,2);
  assert.equal(f.projects()[0].supersededBy,2);
  assert.equal(f.projects()[0].rows[0].runs.length,1);
  assert.match(f.Delivery.body(f.projects()[0]),/历史版本/);
  assert.ok(v2.rows.every(r=>f.app.status(r)==="待验证" && !r.runs.length));
  assert.throws(()=>f.app.readResult(v2,v2.rows[0],book.map(a=>a.join("\t")).join("\n")),/项目/);
  assert.throws(()=>f.receive(j),/旧版方案/);
  const b = packet();
  b.id="project-design-B";
  b.solution.id="B";
  assert.notEqual(f.receive(b).id,v2.id);
  assert.equal(f.projects().length,3);
});

test("本轮单项、多项和全部控制执行卡片、计划与客户文件，实测后保留范围且不改变总判定", async () => {
  const {app,receive,ReportUI,Delivery,Briefing} = fixture();
  const p = receive(packet(4));
  assert.throws(()=>app.selectRound(p,[]));
  assert.throws(()=>app.selectRound(p,[structuredClone(p.rows[0])]));
  app.selectRound(p,[p.rows[0]]);
  const cards = app.view("execute",p);
  assert.match(cards,/选择本轮需求/);
  assert.match(cards,/权限同步配置流程/);
  assert.match(cards,/抽查权限同步样本/);
  assert.doesNotMatch(cards,/工单联动|知识检索|内部全量背景|搜索服务/);
  const book = app.executionBook(p);
  assert.equal(book.length,2);
  assert.match(JSON.stringify(book),/权限同步配置流程/);
  assert.doesNotMatch(JSON.stringify(book),/工单联动|知识检索|内部风险/);
  app.record(p.rows[0],{status:"通过",observed:"同步准确",evidence:"内部路径"});
  p.rows[0].raw = "原始谈话";
  p.rows[0].source = "内部来源";
  p.sign = {name:"内部复核人",note:"内部批注"};
  const after = structuredClone(p);
  const single = ReportUI.scope(after);
  assert.equal(single.rows.length,1);
  assert.equal(single.sign,null);
  assert.equal(Delivery.conclusion(single),"所选需求已验证可行");
  assert.equal(app.decision(p).headline,"暂缓交付");
  for (const output of [ReportUI.inputText(single), Delivery.preview(single),
    await Delivery.file(single).text(), await Briefing.pptx(single).text()]) {
    for (const text of ["方案 v4","权限同步配置流程","抽查权限同步样本","权限同步无遗漏","同步准确","可行"])
      assert.ok(output.includes(text),text);
    assert.doesNotMatch(output,/工单联动|知识检索|内部(?:路径|风险|全量背景|来源|批注|复核人)|原始谈话|搜索服务|R02|R03/);
  }
  app.selectRound(p,p.rows.slice(0,2));
  app.record(p.rows[1],{status:"未通过",observed:"漏检一条",evidence:"内部路径"});
  p.rows[1].plan = "补齐索引并复测";
  const pair = ReportUI.scope(p);
  assert.equal(pair.scopeLabel,"仅选定 2 / 3 项");
  assert.equal(Delivery.conclusion(pair),"所选需求尚未全部达标");
  for (const text of [Delivery.body(pair),JSON.stringify(Briefing.slides(pair))]) {
    assert.match(text,/补齐索引并复测/);
    assert.doesNotMatch(text,/工单联动|内部风险|搜索服务/);
  }
  app.selectRound(p,p.rows);
  const full = ReportUI.scope(p);
  assert.equal(full.scopeLabel,"全部 3 项");
  assert.match(Delivery.body(full),/搜索服务/);
  assert.doesNotMatch(Delivery.body(full),/内部风险|内部来源|内部路径|原始谈话|内部全量背景/);
  assert.equal(Delivery.conclusion(full),"本版方案尚未全部达标");
  for (const r of p.rows.slice(1)) app.record(r,{status:"通过",observed:"已解决"});
  assert.equal(Delivery.conclusion(ReportUI.scope(p)),"本版方案已验证可行");
  assert.match(app.report(p),/内部风险/);
  assert.ok(app.sheets(p).every(s=>s.rows.every(r=>r.length===s.rows[0].length)));
});
