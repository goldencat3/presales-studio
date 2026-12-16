// 目录匹配仅用于形成候选组合，正式评分继续以独立复核的证据为准。
const SolutionUI = (() => {
  const catalog = (p) => p.catalog ?? (p.demo ? Catalog.demo() : []);
  const brief = (p) => [p.goal, ...p.questions.filter((q) => q.state === "已确认")
    .map((q) => [q.answer, q.standard].join(" "))].join("\n");
  const names = (p) => [p.a, p.b];
  const selected = (p, ids) => catalog(p).filter((r) => ids.includes(r.id));
  const evaluate = (p, ids) => Solutions.evaluate(catalog(p), p.tests, brief(p), ids);
  const coverage = (p, ev) => p.tests.length ? ev.score + "% 加权覆盖" : "未设置评分条件";
  function suppliers(p, k) {
    return [...new Set([names(p)[k], ...selected(p, p.bundles?.[k]?.items || [])
      .flatMap((item) => item.line === "通用" ? [item.name] : [item.name, item.line])])];
  }
  function validate(p) {
    Catalog.validate(catalog(p));
    if (p.bundles && (!Array.isArray(p.bundles) || p.bundles.length !== 2 ||
      p.bundles.some((b) => b && (!Array.isArray(b.items) ||
        new Set(b.items).size !== b.items.length || evaluate(p, b.items).issues.length))))
      throw Error("方案组合无效，请检查目录编号、依赖或互斥项");
  }
  function reset(p, k) {
    for (const t of p.tests) t.scores[k] = { rating: "待验证", ref: -1, evidence: "" };
    if (p.volume != null) p.costNeedsReview = true;
  }
  function apply(p, plans) {
    const titles = names(p);
    const next = [...(p.bundles || [null, null])];
    for (const [k, plan] of plans.entries()) {
      if (!plan) continue;
      if (!plan.name?.trim()) throw Error("请填写方案名称");
      const ev = evaluate(p, plan.items);
      if (ev.issues.length) throw Error(ev.issues.join(" "));
      titles[k] = plan.name.trim();
      next[k] = { items: [...new Set(plan.items)] };
    }
    if (titles[0] === titles[1]) throw Error("请为两套方案填写不同名称。");
    const signature = (b) => JSON.stringify([...(b?.items || [])].sort());
    if (next[0] && next[1] && signature(next[0]) === signature(next[1]))
      throw Error("两个组合完全相同，请更换产品或服务。");
    for (const k of [0, 1])
      if (names(p)[k] !== titles[k] || signature(next[k]) !== signature(p.bundles?.[k])) reset(p, k);
    [p.a, p.b] = titles;
    p.bundles = next;
  }
  function replaceCatalog(p, items) {
    Catalog.validate(items);
    const before = catalog(p);
    for (const k of [0, 1]) {
      const plan = p.bundles?.[k];
      if (!plan) continue;
      const changed = plan.items.some((id) =>
        !Catalog.same(before.find((r) => r.id === id), items.find((r) => r.id === id)));
      if (changed) {
        reset(p, k);
        p.bundles[k] = null;
      }
    }
    p.catalog = items;
  }
  function choices(p, ids) {
    const ev = evaluate(p, ids);
    const omitted = p.tests.filter((_, i) => !ev.coverage[i].length).map((t) => t.field);
    return row(chip(coverage(p, ev), "blue"),
        ...(ev.missing.length ? [chip("必须项缺口 " + ev.missing.length, "red")] : [])) +
      selected(p, ids).map((r) => {
        const covers = p.tests.filter((t) => r.capabilities.includes(t.field)).map((t) => t.field);
        return `<div><b>${h(r.name)}</b> ${chip(r.type, "gray")}<small>${h(r.line)} · ${h(covers.join("、") || "配套或依赖项")}</small><p>${h(r.description)}</p><small>技术边界　${h(r.boundary || "待核实")}</small></div>`;
      }).join("") +
      (omitted.length ? note("本次组合未列入　" + omitted.join("、"), "amber") : "") +
      `<small>${h(ev.reason)}</small>`;
  }
  function overview(p) {
    const items = catalog(p);
    const has = p.bundles?.some(Boolean);
    return panel("客户要解决什么问题",
      `<div class="pad stack"><p>${h(p.goal)}</p><small>${p.questions.filter((q) => q.state === "已确认").length} 条已确认访谈 · ${p.tests.length} 个比较维度 · ${items.length} 项产品及服务${p.demo ? " · 模拟项目" : ""}</small>
      ${row(btn("按验收表设计方案", "go:design", "light", "arrow-right"),
        btn("修改客户问题", "solution:goal", "light", "pencil"), btn("产品与服务目录", "solution:catalog", "", "library"),
        btn("导入公司目录", "solution:import", "", "upload"), btn("自定义方案", "solution:manual", "", "pencil"),
        btn("AI 解读两套方案", "solution:interpret", "", "sparkles"))}
      ${items.length ? "<small>本地推荐优先补齐必须项，再比较加权覆盖和客户描述。点击 AI 解读可单独选择发送对比内容。</small>" : note("先导入公司产品与服务，或手动录入。可在“产品与服务目录”下载模板。")}</div>`,
      btn("一键推荐方案", "solution:recommend", "primary", "sparkles")) +
      (has ? `<div class="cards">${[0, 1].map((k) => panel(names(p)[k],
        `<div class="pad stack">${p.bundles[k] ? choices(p, p.bundles[k].items) : empty("尚未搭配产品与服务")}</div>`,
        btn("调整组合", "solution:manual:" + k, "link", "pencil"))).join("")}</div>` : "") +
      '<div class="heading"><div><h2>证据评分</h2><p>目录覆盖表示拟交付范围。下方只计入有已核证据和判断理由的评级。</p></div></div>';
  }
  const warning = () => note("更换组合或方案名称后，该列原评级将退回待验证，成本需重新核对。客户条件、权重和原始证据保留。", "amber");
  function recommend(p) {
    const plans = Solutions.recommend(catalog(p), p.tests, brief(p));
    if (!plans.length)
      return modal("没有找到合适的方案", note("请核对客户问题、产品线和服务依赖。目录的“覆盖条件”要与下方比较维度同名。") +
        row(btn("管理产品目录", "solution:catalog"), btn("选择更多维度", "solution:dimensions")));
    return modal("推荐组合 · 待售前确认",
      note("仅按本项目目录筛选。覆盖率按已覆盖条件的权重占比计算，未验证的产品能力不进入正式评分。" +
        (plans.length === 1 ? "只找到一套适用组合，保留原方案 B。" : "")) +
      columns(...plans.map((plan, k) =>
        `<article class="stack">${input("方案 " + "AB"[k], "plan" + k, plan.name)}${choices(p, plan.items)}</article>`)) + warning(),
      "采用并比较", (v) => change("采用推荐组合", (d) =>
        apply(d, plans.map((plan, k) => ({ name: v["plan" + k], items: plan.items }))), "matrix"), "wide");
  }
  function manual(p, only) {
    const items = catalog(p);
    const slots = only == null ? [0, 1] : [Number(only)];
    // 先安装弹窗，再给新创建的表单绑定实时校验。
    const layout = slots.length === 1 ? (body) => body : columns;
    modal("自定义方案 · 产品与服务",
      note("每套至少选择一个产品。可选本产品线和通用服务，依赖需一并勾选。整列留空时保留原方案。") +
      layout(...slots.map((k) => `<article class="stack">${input("方案 " + "AB"[k], "plan" + k, names(p)[k])}
        <div id="bundle${k}" role="status"></div>
        ${items.map((item, i) => `<div><label class="accept"><input type="checkbox" name="pick${k}_${i}" ${p.bundles?.[k]?.items.includes(item.id) ? "checked" : ""}>${h(item.name)}</label><small>${h(item.id + " · " + item.line + " · " + item.type + " · " + item.capabilities.join("、"))}</small>${item.requires.length ? "<small>需要 " + h(item.requires.join("、")) + "</small>" : ""}</div>`).join("")}</article>`)) +
      warning(), "保存组合", (v) => {
        const plans = [null, null];
        for (const k of slots) {
          const ids = items.filter((_, i) => v["pick" + k + "_" + i]).map((r) => r.id);
          if (ids.length) plans[k] = { name: v["plan" + k], items: ids };
        }
        if (!plans.some(Boolean)) throw Error("请勾选产品与服务。");
        return change("自定义产品与服务组合", (d) => apply(d, plans), "matrix");
      }, slots.length === 1 ? "drawer" : "wide");
    const form = $("#dialogform");
    form.onchange = () => {
      $("#err").textContent = "";
      const sel = new FormData(form);
      for (const k of slots) {
        const ids = items.filter((_, i) => sel.has("pick" + k + "_" + i)).map((r) => r.id);
        const ev = evaluate(p, ids);
        $("#bundle" + k).innerHTML = !ids.length ? chip("尚未选择") :
          ev.issues.length ? note(ev.issues.join(" "), "amber") : chip(coverage(p, ev), "blue");
      }
    };
    form.onchange();
  }
  const catalogTable = (items, edit) => table(["产品或服务", "功能与覆盖条件", "适用场景", "技术边界"],
    items.map((r, i) => tr(edit ? "solution:item:" + i : "",
      '<div class="maincell"><b>' + h(r.name) + "</b><small>" + h([r.id, r.line, r.type].join(" · ")) + "</small></div>",
      h(r.feature || r.capabilities.join("、")) + (r.feature ? "<small>" + h(r.capabilities.join("、")) + "</small>" : ""),
      h(r.description), h(r.boundary || "待核实") + "<small>" +
        h(r.source ? "来源　" + cut(r.source, 34) : "待补来源") + "</small>")));
  const directoryTarget = () => tab === "library" ? "library" : "matrix";
  function directory(p) {
    return modal("产品与服务目录 · " + p.name,
      note("每行一项产品或服务，多个能力或编号用 | 分隔。以第一张可见工作表为准。只在当前项目保存，其他项目可导入同一份目录。") +
      row(btn("新增产品或服务", "solution:item", "primary", "plus"),
        btn("导入目录", "solution:import", "", "upload"),
        btn("下载模板", "solution:template", "light", "sheet"),
        ...(catalog(p).length ? [btn("导出当前目录", "solution:export")] : [])) +
      "<small>点击条目可修改。目录更新后，涉及变动产品的组合需要重新搭配。</small>" +
      catalogTable(catalog(p), true), "", null, "wide");
  }
  function editItem(p, i) {
    const items = catalog(p);
    const item = items[i] || { line: "通用", type: "产品", capabilities: [], requires: [], excludes: [] };
    return modal("编辑产品与服务",
      columns(input("唯一编号", "id", item.id), input("名称", "name", item.name)) +
      columns(input("产品线", "line", item.line), input("类型", "type", item.type, ["产品", "服务"])) +
      input("覆盖条件 · 多项用 | 分隔", "capabilities", item.capabilities.join("|")) +
      "<small>当前比较维度　" + h(p.tests.map((t) => t.field).join(" | ") || "可自定义") + "</small>" +
      opt("功能说明 · 具体能做什么", "feature", item.feature, "area", 'maxlength="4000"') +
      columns(input("适用场景 · 什么情况下选它", "description", item.description, "area"),
        opt("技术边界 · 前提和限制", "boundary", item.boundary, "area", 'maxlength="4000" placeholder="未填写时标为待核实"')) +
      opt("来源 · 资料名称、版本或公开链接", "source", item.source, "text", 'maxlength="4000"') +
      (item.source ? link(item.source, "核对原始网页") : "") +
      opt("来源摘录", "quote", item.quote, "area", 'maxlength="4000"') +
      columns(opt("依赖编号", "requires", item.requires.join("|")), opt("互斥编号", "excludes", item.excludes.join("|"))) +
      note("编辑已选用的目录项会撤回相关组合与评级，成本需复核。"), "保存目录项", (v) => {
        for (const key of ["capabilities", "requires", "excludes"])
          v[key] = v[key] ? v[key].split(/[|｜]/).map((t) => t.trim()) : [];
        const next = items.slice();
        next[i == null ? items.length : +i] = v;
        return change("更新目录 · " + cut(v.name, 48), (d) => replaceCatalog(d, next), directoryTarget());
      });
  }
  function exportCatalog(p, template) {
    const sheets = [{ name: "产品与服务", rows: Catalog.rows(template ? [] : catalog(p), true) }];
    if (template) sheets.push({ name: "填写说明", rows: [
      ["字段", "填写方法"],
      ["编号、名称", "每项填一行，编号必须唯一。每个项目最多 " + Catalog.limit + " 项。"],
      ["产品线、类型", "例如企业搜索。可跨产品线使用的服务填通用。类型填写产品或服务。"],
      ["覆盖条件", "多个条件用 | 分隔。本地比较按同名条件匹配，例如混合检索|权限边界。"],
      ["适用场景", "填写什么角色在什么流程中会用到。以上六列必填。"],
      ["依赖编号、互斥编号", "填写同一工作表内的编号，多项用 | 分隔。可留空。"],
      ["功能说明、技术边界", "分别记录提供的能力、适用版本、技术前提、限制和排除项。未知可填待核实。"],
      ["来源、来源摘录", "填写手册名称与版本或公开链接，并附原文。请勿填写密钥或客户原话。"],
    ] });
    return save(template ? "产品目录模板.xlsx" : "当前产品目录.xlsx", OfficeIO.xlsx(sheets));
  }
  function dimensions(p) {
    const choices = [...new Set([...catalog(p).flatMap((r) => r.capabilities),
      "实施周期","数据迁移","运维支持","合规审计","系统集成","成本预算","性能容量","可用性","用户培训","数据驻留","私有化部署","多语言","灾备恢复"])]
      .filter((v) => !p.tests.some((t) => t.field === v));
    return modal("选择更多比较维度",
      note("按客户要求勾选项目，填写相对权重。总分自动归一，必须项独立判断。新增项先列为待验证。") +
      table(["选入比较", "权重", "必须项"], choices.map((name, i) => tr("",
        `<label><input type="checkbox" name="add${i}"> ${h(name)}</label>`,
        `<input aria-label="${h(name)}权重" type="number" min="1" max="1000" value="10" name="w${i}">`,
        `<input aria-label="${h(name)}必须项" type="checkbox" name="must${i}">`))) +
      btn("自定义其他维度", "criterion:new", "link", "plus"), "添加所选维度", (v) =>
        change("扩展方案比较维度", (d) => {
          const before = d.tests.length;
          choices.forEach((field, i) => {
            if (!v["add" + i]) return;
            const weight = Number(v["w" + i]);
            if (!(weight >= 1 && weight <= 1000)) throw Error("请填写 1 到 1000 的权重。");
            d.tests.push({ field, weight, must: !!v["must" + i],
              scores: [0, 1].map(() => ({ rating: "待验证", ref: -1, evidence: "" })) });
          });
          if (d.tests.length === before) throw Error("请勾选至少一个维度。");
        }, "matrix"));
  }
  function interpret(p) {
    if (!p.tests.length) throw Error("请先选择比较维度，设置权重。");
    const checked = [0,1].map(k => Field.score(p,k));
    const text = [
      "客户目标　" + p.goal,
      ...[0,1].map(k => "方案 " + "AB"[k] + "　" + names(p)[k] + "　" + checked[k].state +
        "，根据证据评分 " + checked[k].lo + " 至 " + checked[k].hi + " 分。" +
        (p.bundles?.[k] ? "所选组合　" + selected(p,p.bundles[k].items).map(i => i.name).join("、") : "")),
      "每项条件按方案 A、方案 B 的顺序列出。待验证项没有足够证据。",
      ...p.tests.map((item,i) => item.field + "（权重 " + item.weight + "，" + (item.must ? "必须" : "建议") +
        "）　" + checked[0].cells[i] + " / " + checked[1].cells[i]),
    ].join("\n");
    return ModelUI.compose({title:"AI 解读两套方案",task:"selection",text,
      done:reply=>ModelUI.draft("方案选择建议",reply,"方案选择建议")});
  }
  function action(p, x, y) {
    if (x === "interpret") return interpret(p);
    if (x === "catalog") return directory(p);
    if (x === "item") return editItem(p, y);
    if (x === "goal") return modal("客户要解决什么问题", input("业务目标、限制和场景", "goal", p.goal, "area"),
      "保存问题", (v) => change("更新选型目标", (d) => { d.goal = v.goal; d.advice = []; }, "matrix"));
    if (x === "template" || x === "export") return exportCatalog(p, x === "template");
    if (x === "import")
      return pick(".csv,.tsv,.xlsx", (text, name) => {
        const items = Catalog.parse(text);
        if (proj() !== p) throw Error("项目已变更，请重新选择目录。");
        const existing = catalog(p);
        const conflict = existing.some(a => items.some(b => a.id === b.id));
        const canAdd = existing.length && !conflict && existing.length + items.length <= Catalog.limit;
        const choice = canAdd ? input("导入方式", "merge",
          tab === "library" && p.catalog ? "add" : "replace",
          [["add", "追加并保留已有的 " + existing.length + " 项"], ["replace", "替换本项目全部目录"]]) : "";
        const reason = !existing.length || canAdd ? "" : conflict ? "已有同编号条目，不能追加。" : "追加后超过目录上限。";
        modal("核对目录 · " + cut(name, 48), choice +
          note(reason + (existing.length && !canAdd ? "本次将替换当前项目全部目录。" : "") +
            "替换时，已选产品发生变化会撤回相关组合与评分，原始证据保留。", "amber") +
          catalogTable(items, false), (existing.length && !canAdd ? "确认替换为 " : "导入 ") + items.length + " 项", (v) =>
          change("导入产品与服务目录", (d) => replaceCatalog(d,
            canAdd && v.merge === "add" ? [...existing, ...items] : items), directoryTarget()), "wide");
      });
    if (x === "dimensions") return dimensions(p);
    if (!catalog(p).length) return directory(p);
    if (x === "recommend") return recommend(p);
    if (x === "manual") return manual(p, y);
  }
  function rows(p) {
    return [0, 1].flatMap((k) => {
      const b = p.bundles?.[k];
      if (!b) return [];
      const ev = evaluate(p, b.items);
      return selected(p, b.items).map((item) => [names(p)[k], item.name, item.type, item.line,
        item.capabilities.join("、"), item.description, coverage(p, ev), ev.reason]);
    });
  }
  return { action, overview, suppliers, validate, rows, apply, replaceCatalog, catalog, catalogTable };
})();
