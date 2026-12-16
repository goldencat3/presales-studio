// 设计工作台只负责生成候选、解释匹配依据和交接。证据评分与 PoC 实测各自留存。
const DesignUI = (() => {
  const pad = html => '<div class="pad stack">' + html + '</div>';
  const info = text => '<small>' + h(text) + '</small>';
  const slot = k => ["A","B"][k];
  const version = p => "第 " + p.design.version + " 版";
  const formula = "初评分 = 目录声明覆盖的需求权重之和 ÷ 全部已确认需求权重 × 100。未匹配项计零分。此分数不代表实测通过率。";
  function journey(p) {
    const req = Design.requirements(p), n = Design.catalog(p).length;
    const ready = Design.current(p);
    const stages = [
      ["客户访谈", req.length ? req.length + " 项已确认" : "准备拜访提纲","meet"],
      ["产品与服务", n ? n + " 个目录条目" : "导入公司目录","library"],
      ["方案设计", ready ? p.design.plans.length + " 套可比较" : "按需求组合产品","design"],
      ["PoC 验证", ready ? "选择方案交接" : "先确定候选方案",ready ? "report" : "design"],
    ];
    const next = !req.length ? 0 : !n ? 1 : !ready ? 2 : 3;
    return '<nav class="journey" aria-label="售前流程">' + stages.map(([label,detail,t],i) =>
      '<button type="button" data-a="go:' + t + '"' + (i === next ? ' aria-current="step"' : "") +
      '><span>0' + (i+1) + '</span><div><b>' + label + '</b>' + info(detail) + '</div></button>').join("") + "</nav>";
  }
  function mapping(p) {
    const req = Design.requirements(p), opts = [["","暂未匹配"],...Design.fields(p)];
    modal("核对需求与产品能力", note("每项选择一个主要能力。对照验收条件核实建议，复杂需求可先在访谈中分开确认。权重越大，对总分影响越大。") +
      req.map((r,i) => '<article class="stack"><b>' + h(r.qid + " · " + r.question) +
        '</b><p>' + h(r.standard) + '</p>' + columns(opt("主要能力","f"+i,r.field,opts),
          input("权重（1 到 1000）","w"+i,r.weight,"number",'min="1" max="1000" step="1"')) + '</article>').join(""),
      "保存对应关系", v => change("核对方案设计的需求与权重", d => {
        d.designMap = req.map((r,i) => ({qid:r.qid, revision:r.revision, field:v["f"+i], weight:Number(v["w"+i])}));
      }, "design"), "wide");
  }
  function gap(ev) {
    const ids = ev.rows.filter(r => r.must && !r.points).map(r => r.qid);
    return ids.length ? "必须项缺口 · " + ids.join("、") : "目录覆盖全部必须项";
  }
  function detail(p,s,k,showActions) {
    const ev = Design.evaluate(p,s);
    const body = row(chip(ev.score + " 分","blue"), chip(gap(ev),ev.missing.length ? "amber" : "green")) +
      '<p>' + h(s.summary) + '</p>' +
      ev.selected.map(i => '<div><b>' + h(i.name) + '</b><p>' + h(i.feature || i.description) +
        '</p>' + info("边界 · " + (i.boundary || "待核实")) + '</div>').join("") +
      '<div><b>实施步骤</b><p>' + h(s.steps) + '</p></div>' +
      '<details><summary>查看逐项做法和风险</summary>' + ev.rows.map((r,i) =>
        '<article><b>' + h(r.qid + " · " + r.question) + '</b><p>' + h(s.rows[i].approach) +
        '</p>' + info("风险 · " + s.rows[i].risks) + (!r.points ? note(r.reason,"amber") : "") + '</article>').join("") + '</details>' +
      (showActions ? row(btn("编辑方案","design:edit:" + k), ...transferButtons(k)) : "");
    return panel(slot(k) + " · " + s.name, pad(body));
  }
  const transferButtons = k => [
    ...(suite ? [btn("发起 PoC","design:handoff:"+k,"primary","arrow-right")] : []),
    btn("导出交接单","design:export:"+k,"light","download"),
  ];
  function compare(p,plans) {
    const values = plans.map(s => Design.evaluate(p,s));
    const req = values[0].rows;
    const head = ["已确认需求","权重", ...plans.map((s,k) => slot(k) + " · " + values[k].score + " 分")];
    const body = req.map((q,i) => tr("", "<b>" + h(q.qid + " · " + q.priority) + "</b><p>" + h(q.standard) + "</p>",
      h(q.weight), ...values.map(ev => {
        const r = ev.rows[i];
        return chip(r.points + "/" + r.weight,r.points ? "green" : "amber") + "<p>" + h(r.reason) + "</p>";
      })));
    let hint = "";
    if (plans.length === 2) {
      const [a,b] = values;
      const ordering = a.missing.length - b.missing.length || b.score - a.score;
      const diff = values.map((v,k) => {
        const only = v.selected.filter(i => !plans[1-k].items.includes(i.id));
        return only.length ? slot(k) + " 的区别在于" + only.map(i => i.name + "的适用场景是“" +
          i.description.replace(/。$/, "") + "”，" + (i.boundary || "边界待核实。")).join(" ") :
          slot(k) + " 的组件均包含在另一套中。";
      });
      hint = note((ordering ? "按必须项缺口较少、加权分较高的顺序，优先验证 " +
        (ordering < 0 ? "A" : "B") + "。":"两套目录匹配相同，需结合实际边界、成本和 PoC 结果判断。") +
        diff.join(" "));
    }
    return panel("按验收条件比较", table(head,body) + pad(hint + info(formula)));
  }
  function review(p,plans,origin) {
    Design.check(p,plans);
    modal("复核" + origin + "方案", note("共 " + plans.length + " 套候选。请逐项核对组件、限制和实施做法。保存将更新当前方案，不修改已交接的验证项目、独立评分或成本。") +
      compare(p,plans) + plans.map((s,k) => detail(p,s,k,false)).join(""),
      "保存为第 " + ((p.design?.version || 0)+1) + " 版", () =>
        change("保存" + origin + "方案", d => Design.adopt(d,plans), "design"), "wide");
  }
  function edit(p,k) {
    const s = p.design.plans[k];
    modal("调整方案 " + slot(k), input("方案名称","name",s.name,"text",'maxlength="200"') +
      input("适用条件与取舍","summary",s.summary,"area",'maxlength="3000"') +
      input("实施步骤","steps",s.steps,"area",'maxlength="3000"') +
      Design.requirements(p).map((q,i) => '<article class="stack"><b>' + h(q.qid + " · " + q.standard) + '</b>' +
        input("怎么做","a"+i,s.rows[i].approach,"area",'maxlength="3000"') +
        input("限制或风险","r"+i,s.rows[i].risks,"area",'maxlength="3000"') + '</article>').join(""),
      "保存新版", v => change("修订方案 " + slot(k), d => {
        const plans = d.design.plans, plan = plans[k];
        Object.assign(plan,{name:v.name,summary:v.summary,steps:v.steps});
        plan.rows.forEach((r,i) => { r.approach=v["a"+i]; r.risks=v["r"+i]; });
        Design.adopt(d,plans);
      }, "design"),"wide");
  }
  function book(p) {
    const overview = [["方案","版本","适用场景与取舍","产品与服务","实施步骤","目录初评分","必须项核对"]];
    const rows = [["方案","需求编号","修订号","需求问题","验收条件","验证方法","优先级","对应能力","权重","得分","依据","实施做法","风险"]];
    const components = [["方案","产品或服务","产品线","功能","场景","技术边界"]];
    p.design.plans.forEach((s,k) => {
      const ev = Design.evaluate(p,s), packet = Design.packet(p,k);
      const sol = packet.solution, title = (p.demo ? "合成演练 · " : "") + slot(k) + " · " + sol.name;
      overview.push([title,version(p),s.summary,sol.components.join("、"),s.steps,ev.score,gap(ev)]);
      ev.rows.forEach((r,i) => rows.push([title,r.qid,r.revision,r.question,r.standard,packet.items[i].method,
        r.priority,r.field,r.weight,r.points,r.reason,sol.items[i].approach,sol.items[i].risks]));
      ev.selected.forEach(i => components.push([title,i.name,i.line,i.feature || "待核实",i.description,i.boundary || "待核实"]));
    });
    overview.push(["评分口径",formula]);
    const sheets = [overview,rows,components].map((list,i) => ({name:["方案比较","需求与实施","组件边界"][i],
      rows:list.map(line => line.map(v => typeof v === "string" ? Discovery.redact(v,p) : v))}));
    save("方案设计-第"+p.design.version+"版.xlsx",OfficeIO.xlsx(sheets));
  }
  function handoffPanel(p) {
    if (!Design.current(p)) return panel("用方案启动 PoC",
      pad(note(p.design ? "需求或目录发生变化，请重新生成方案。" : "先把已确认需求与产品组合成方案，再逐项验证可行性。")),
      btn("方案设计","go:design","primary"));
    return panel("选择要验证的方案 · " + version(p), pad(p.design.plans.map((s,k) =>
      row("<b>" + h(slot(k) + " · " + s.name) + "</b>",...transferButtons(k))).join("")));
  }
  function transfer(p,k,download) {
    const j = Design.packet(p,k);
    modal("核对 PoC 交接范围", note("仅包含这套方案和 " + j.items.length +
      " 项已确认需求。在 PoC Bridge 中可选部分或全部验证。请检查下方完整交接内容，尤其是自由填写的文字和技术细节。") +
      (p.noExternal ? chip("继承项目外发限制","green") : "") +
      '<pre>' + h(JSON.stringify(j,null,2)) + '</pre>', download ? "确认下载" : "确认交接", () => {
        closeModal();
        if (download) return save("PoC-" + slot(k) + "-v" + j.solution.version + ".json",j);
        return loadApp("bridge").then(() => Bridge.handoff(j));
      }, "wide");
  }
  function view(p) {
    const req = Design.requirements(p), items = Design.catalog(p), ok = Design.current(p);
    const ready = req.length && items.some(i => i.type === "产品");
    let page = base("方案设计","从确认过的验收条件出发，比较产品组合、实施做法和技术限制。",
      row(btn("客户访谈","go:meet"),btn("产品与服务","go:library")));
    if (!ready) return page + panel("准备方案",pad(note(!req.length ?
      "请先整理客户反馈，至少确认一项需求及验收条件。" : "请先导入包含核心产品的公司目录。") +
      row(btn(!req.length ? "去确认需求" : "去导入产品",!req.length ? "go:meet" : "go:library","primary"))));
    const inputs = table(["需求","验收条件","主要能力","权重"],req.map(q => tr("design:map",
      "<b>" + h(q.qid) + "</b> " + chip(q.priority) + "<p>" + h(q.question) + "</p>",
      h(q.standard),chip(q.field || "暂未匹配",q.field ? "blue":"amber"),h(q.weight))));
    page += panel("已确认 " + req.length + " 项 · 目录 " + items.length + " 条",
      (ok ? '<details class="pad"><summary>核对选型依据</summary>' + inputs + '</details>' : inputs) +
      pad(info("请先核对主要能力和权重。仅使用已确认的需求，不读取原话栏。") +
        row(btn("本地生成方案","design:local","primary","layers"),btn("AI 定制方案","design:ai","light","sparkles"),
          ...(p.bundles?.some(Boolean) ? [btn("使用自选组合","design:custom")] : []),
          btn("自选产品组合","go:matrix","link"))),btn("调整能力和权重","design:map","","sliders-horizontal"));
    if (!ok) return page + (p.design ? note("需求、权重或目录已变更。旧版已停止交接，请重新生成。","amber") : "");
    const plans = p.design.plans;
    return page + row("<h2>候选方案 · " + version(p) + "</h2>",btn("下载方案对比表","design:book","","sheet"),
      btn("带入评分与成本","design:apply","light","scale")) +
      compare(p,plans) + '<div class="design-grid">' + plans.map((s,k) => detail(p,s,k,true)).join("") + '</div>';
  }
  function action(p,x,y) {
    if (x === "map") return mapping(p);
    if (x === "local") return review(p,Design.generate(p),"本地生成的");
    if (x === "custom") {
      const plans = p.bundles.map((b,k) => b && ({items:b.items,name:[p.a,p.b][k]})).filter(Boolean);
      return review(p,Design.generate(p,2,plans),"自选");
    }
    if (x === "ai") {
      if (!ModelUI.available()) return ModelUI.open();
      if (p.noExternal) return actionPrivacy();
      return modal("AI 定制方案",input("希望生成几套","count",2,[[1,"一套"],[2,"两套供比较"]]) +
        opt("补充设计偏好，不填也可以","preference","","area",'maxlength="1000" placeholder="例如优先复用现有系统，或尽量减少实施环节"') +
        note("下一步可检查和删减发送内容。模型只能选用目录内的组件，初评分由本地计算。"),
        "检查发送内容", v => ModelUI.compose({title:"核对 AI 设计输入", task:"design",
          text:JSON.stringify({count:Number(v.count),preference:Discovery.redact(v.preference,p),...Design.materials(p)},null,2),
          done:(answer,config,sent) => review(p,Design.fromAI(p,answer,sent,Number(v.count))," AI 生成的")}));
    }
    if (!Design.current(p)) throw Error("需求或目录已变，请先重新生成方案。");
    if (x === "edit") return edit(p,Number(y));
    if (x === "handoff" || x === "export") return transfer(p,Number(y),x === "export");
    if (x === "book") return book(p);
    if (x === "apply") return modal("带入评分与成本",
      note("将按顺序替换 " + p.design.plans.length + " 套组合。变更组合的原评分退回待验证，原成本需复核。","amber"),
      "确认带入", () => change("用当前方案更新待评分组合",d=>SolutionUI.apply(d,d.design.plans),"matrix"));
  }
  return {journey,view,action,handoffPanel};
})();
