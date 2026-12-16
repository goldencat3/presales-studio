// 只使用确认版的问题与验收条件。AI 不可决定目录匹配分、客户确认或验证结果。
const Design = (() => {
  const validText = (s, n = 3000) => typeof s === "string" && !!s.trim() && s.length <= n;
  const clean = (p, text) => Discovery.redact(text, p).trim();
  const unique = a => [...new Set(a)];
  const catalog = p => p.catalog ?? (p.demo ? Catalog.demo() : []);
  const fields = p => unique(catalog(p).flatMap(i => i.capabilities).concat((p.tests || []).map(t => t.field)));
  function suggest(text, choices) {
    const direct = choices.filter(s => text.includes(s)).sort((a,b) => b.length - a.length);
    if (direct.length) return direct[0];
    const patterns = [
      ["权限边界", /越权|权限|隔离|内部折扣/], ["重排序", /重排|首条/],
      ["混合检索", /故障码|正确段落|混合搜索/], ["检索筛选", /型号|过期条目/],
      ["导入限制", /导入|最大手册/], ["系统集成", /对接|接口/],
      ["性能容量", /并发|延迟|吞吐/], ["成本预算", /预算|成本/],
    ];
    return patterns.find(([s,r]) => choices.includes(s) && r.test(text))?.[0] || "";
  }
  function requirements(p) {
    const choices = fields(p);
    return p.questions.filter(q => q.state === "已确认" && q.answer?.trim() && q.standard?.trim() && q.by?.trim())
      .map(q => {
        const revision = q.revision || 1;
        const saved = p.designMap?.find(m => m.qid === q.id && m.revision === revision);
        const field = saved ? (choices.includes(saved.field) ? saved.field : "") :
          suggest(q.question + " " + q.standard, choices);
        const must = q.priority !== "建议";
        const weight = saved?.weight ?? Math.min(1000, Math.max(1, Math.round(
          Number(p.tests?.find(t => t.field === field)?.weight) || (must ? 2 : 1))));
        return {qid:q.id, revision, question:clean(p,q.question), standard:clean(p,q.standard),
          method:clean(p,q.method || ""), priority:must ? "必须" : "建议",
          protocol:q.protocol || "manual", field, weight, must};
      });
  }
  function materials(p) {
    return {requirements:requirements(p), catalog:catalog(p).map(i => ({
      id:i.id, name:clean(p,i.name), type:i.type, line:clean(p,i.line), capabilities:i.capabilities,
      description:clean(p,i.description), feature:clean(p,i.feature || ""), boundary:clean(p,i.boundary || ""),
      requires:i.requires || [], excludes:i.excludes || [],
    }))};
  }
  // 用于提示项目输入变化，不是数字签名。无需另存一份可读的访谈记录或目录。
  function stamp(p) {
    const text = JSON.stringify(materials(p));
    let a = 2166136261, b = 5381;
    for (const c of text) {
      a = Math.imul(a ^ c.codePointAt(0), 16777619);
      b = Math.imul(b, 33) ^ c.codePointAt(0);
    }
    return [text.length, a, b].join("/");
  }
  const brief = req => req.map(q => q.question + " " + q.standard).join(" ");
  function evaluate(p, plan) {
    const req = requirements(p), items = catalog(p);
    const ev = Solutions.evaluate(items, req, brief(req), plan.items);
    if (ev.issues.length) throw Error(ev.issues.join(" "));
    const selected = plan.items.map(id => items.find(i => i.id === id));
    const rows = req.map((q,k) => {
      const covers = selected.filter(i => ev.coverage[k].includes(i.id));
      const reason = covers.length ? covers.map(i => i.name).join("、") + " 列有“" + q.field + "”" :
        q.field ? "组合未列出“" + q.field + "”" : "尚未指定对应能力";
      return {...q, covers, reason, points:covers.length ? q.weight : 0};
    });
    return {...ev, selected, rows, total:req.reduce((a,q) => a + q.weight,0)};
  }
  function structure(plans) {
    if (!Array.isArray(plans) || ![1,2].includes(plans.length)) throw Error("请提供一套或两套方案。");
    const combos = new Set(), names = new Set();
    for (const s of plans) {
      if (!validText(s?.name,200) || !validText(s.summary) || !validText(s.steps) ||
          !Array.isArray(s.items) || !s.items.length || !s.items.every(i => validText(i,4000)) ||
          unique(s.items).length !== s.items.length || !Array.isArray(s.rows) || !s.rows.length ||
          s.rows.some(r => !validText(r?.qid,4000) || !validText(r.approach) || !validText(r.risks)) ||
          unique(s.rows.map(r => r.qid)).length !== s.rows.length)
        throw Error("请检查方案名称、组件编号、实施步骤和逐项风险，编号不能重复。");
      combos.add(JSON.stringify([...s.items].sort()));
      names.add(s.name.trim());
    }
    if (combos.size !== plans.length || names.size !== plans.length)
      throw Error("两套方案须使用不同名称及不同产品或服务组合。");
  }
  function check(p, plans) {
    structure(plans);
    const req = requirements(p);
    if (!req.length) throw Error("请先在客户访谈中确认需求。");
    for (const plan of plans) {
      if (plan.rows.length !== req.length || plan.rows.some((r,k) => r.qid !== req[k].qid))
        throw Error("方案须逐项对应全部已确认需求。");
      evaluate(p,plan);
    }
  }
  function generate(p, count = 2, custom) {
    const {catalog:items, requirements:req} = materials(p);
    const choices = custom || Solutions.recommend(items, req, brief(req)).slice(0,count).map(choice => {
      // 关键词只参与排序。附加服务须补上具体需求或为所选组件的依赖。
      const ids = new Set(choice.items);
      const base = Solutions.evaluate(items, req, "", choice.items);
      for (const id of [...choice.items].reverse()) {
        if (items.find(i=>i.id === id).type !== "服务") continue;
        const next = Solutions.evaluate(items, req, "", [...ids].filter(i => i !== id));
        if (!next.issues.length && next.coverage.every((matches,k) => matches.length || !base.coverage[k].length))
          ids.delete(id);
      }
      const product = items.find(i=>i.id === choice.items[0]);
      return {name:product.name + (ids.size > 1 ? " + " + (ids.size - 1) + " 项配套" : ""), items:[...ids]};
    });
    if (!choices.length) throw Error("没有匹配的组合。请调整需求对应的能力，或先在评分与成本中自选组合。");
    const plans = choices.map(c => {
      const {selected, rows} = evaluate(p,c);
      const core = selected.find(i => i.type === "产品");
      const names = selected.map(i => i.name).join("、");
      return {name:c.name, items:c.items, summary:core.description + " 采用" + names +
        "。重点核对" + (core.boundary || "部署条件、接口和性能边界。"),
        steps:"按验收条件准备获授权的样本、角色和对照结果。配置" + names +
          "。逐项执行正例、反例并记录偏差。未达标项整改后用同一批样本复测。",
        rows:rows.map(r => ({
          qid:r.qid, approach:r.covers.length ? r.covers.map(i => i.name + "负责" +
            (i.feature || i.description)).join(" ") :
            "当前组合缺少对应能力，先补齐产品证明或调整范围，再安排测试。",
          risks:r.covers.map(i => i.boundary || i.name + "的适用边界待核实。").join(" ") ||
            r.reason + "，不得据此承诺可交付。",
        }))};
    });
    check(p,plans);
    return plans;
  }
  function fromAI(p, answer, sent, count) {
    let parsed, source;
    try {
      source = JSON.parse(sent);
      parsed = JSON.parse(answer.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));
    } catch { throw Error("发送内容或模型回复缺少完整 JSON，未保存。请缩小范围后重试。"); }
    const plans = parsed?.plans;
    structure(plans);
    const req = requirements(p);
    if (plans.length > count || !Array.isArray(source?.requirements) ||
        !req.every(q => source.requirements.some(r => r?.qid === q.qid)) ||
        !Array.isArray(source.catalog) || plans.some(s => s.items.some(id => !source.catalog.some(i => i?.id === id))))
      throw Error("方案数量或编号超出本次发送范围。");
    const result = plans.map(s => ({
      name:s.name.trim(), items:s.items, summary:s.summary.trim(), steps:s.steps.trim(),
      rows:s.rows.map(({qid,approach,risks}) => ({qid,approach:approach.trim(),risks:risks.trim()}))
        .sort((a,b) => req.findIndex(q => q.qid === a.qid) - req.findIndex(q => q.qid === b.qid)),
    }));
    check(p,result);
    return result;
  }
  const current = p => !!p.design && p.design.stamp === stamp(p);
  function validate(p) {
    if (p.designMap !== undefined && (!Array.isArray(p.designMap) ||
        p.designMap.some(r => !validText(r?.qid,4000) || !Number.isSafeInteger(r.revision) || r.revision < 1 ||
        typeof r.field !== "string" || !Number.isInteger(r.weight) || r.weight < 1 || r.weight > 1000) ||
        unique(p.designMap.map(r => r.qid)).length !== p.designMap.length)) throw Error("请核对方案的需求权重。");
    if (p.design === undefined) return;
    const d = p.design;
    if (!Number.isSafeInteger(d?.version) || d.version < 1 || !validText(d.stamp,80))
      throw Error("方案版本无效。");
    structure(d.plans);
    if (current(p)) check(p,d.plans);
  }
  function adopt(p, plans) {
    check(p,plans);
    p.design = {plans, stamp:stamp(p), version:(p.design?.version || 0) + 1};
    validate(p);
  }
  function packet(p,k) {
    if (!current(p)) throw Error("需求或目录已变，请重新生成方案。");
    const plan = p.design.plans[k], slot = ["A","B"][k];
    check(p,p.design.plans);
    const {rows,selected} = evaluate(p,plan);
    const name = clean(p,plan.name);
    const components = selected.map(i => clean(p,i.name));
    if (components.some(s => !validText(s,256))) throw Error("请将产品名称控制在 256 字以内。");
    return {
      type:"fieldbrief-handoff-2", id:p.id + "-design-" + slot, client:"客户项目", owner:"售前负责人",
      name:name + " · 验证", demo:!!p.demo, noExternal:!!p.noExternal,
      solution:{id:slot, name, version:p.design.version, components,
        summary:clean(p,plan.summary + "\n实施步骤：" + plan.steps),
        items:plan.rows.map((r,i) => ({qid:r.qid, approach:clean(p,r.approach),
          risks:clean(p,(rows[i].points ? "" : rows[i].reason + "。") + r.risks)}))},
      items:rows.map(q => ({id:q.qid, question:q.question, answer:q.question, by:"已记录确认",
        standard:q.standard, method:q.method || "按验收条件逐项记录预期、实测结果和证据。",
        priority:q.priority, protocol:q.protocol, revision:q.revision, state:"已确认", ref:""})),
    };
  }
  return Object.freeze({requirements, catalog, fields, materials, evaluate, generate, fromAI, current,
    validate, check, adopt, packet});
})();
if (typeof module !== "undefined") module.exports = Design;
