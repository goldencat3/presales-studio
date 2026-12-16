// 调研、证据版本、方案评分与客户确认分别留存。
const Field = (() => {
  const nav = [
    ["home", "调研总览", "layout-dashboard"],
    ["meet", "客户访谈", "messages-square"],
    ["library", "产品与服务", "layers"],
    ["design", "方案设计", "route"],
    ["matrix", "评分与成本", "scale"],
    ["sources", "资料检索", "library"],
    ["claims", "证据复核", "scan-search"],
    ["report", "简报与交接", "file-output"],
  ];
  const blank = (v) => ({
    id: uid(),
    ...v,
    docs: [],
    cards: [],
    tests: [],
    questions: [],
    advice: [],
    invalid: [],
    threshold: 180,
    costs: [{}, {}],
    seconds: 0,
  });
  const options = ["待验证", "满足", "部分满足", "不满足"];
  const kinds = ["候选事实", "分析推断", "待验证"];
  let matches = [],
    t0 = null;
  function seed() {
    const p = blank({
      name: "售后知识库选型",
      client: "岚桥制造",
      owner: "徐清",
      demo: true,
      a: "百炼",
      b: "Azure",
      goal: "客服跨产品线查询故障码和手册，保证不同部门看不到彼此受限的内容。",
    });
    const tasks = [
      [
        "混合检索",
        25,
        true,
        "出现 E104 及其口语描述时，客服希望找到什么？",
        "固定 20 道已标注问题，正确段落进入前五的比例至少 90%，禁用文档暴露为零。",
        "需要按原始故障码和口语描述检索同一套维修手册。",
      ],
      [
        "重排序",
        15,
        false,
        "更在意首条命中，还是首次返回时间？",
        "冻结首轮候选，对照重排前后的首条命中率与 P95。",
      ],
      [
        "导入限制",
        15,
        false,
        "现有手册最大多大、位于哪里、怎样更新？",
        "用最大手册核验首页与尾页的检索，比较两种导入路径。",
      ],
      [
        "检索筛选",
        15,
        false,
        "同一型号的旧版手册会不会影响客服答复？",
        "同标题不同版本各 10 份，按有效日期筛选，不得返回过期条目。",
      ],
      [
        "权限边界",
        30,
        true,
        "代理商是否能查看内部维修价格和折扣？",
        "用两组授权测试账号执行 20 个跨部门用例。检索、回复和引用中越权暴露均须为 0。",
        "代理商不能查看内部折扣，引用链接也不得打开内部资料。",
      ],
    ];
    const methods = [
      "冻结题库和标准段落，逐题记录返回顺序，检查前五条是否命中，并核对全部返回文档的权限。",
      "两组使用同一批候选，记录重排前后的首条命中和每次耗时，请客户确认可接受的等待时间。",
      "从最大样本手册的首尾页各抽取一段，按两种方式导入，再分别查询并核对原文。",
      "保留同名的新旧手册，按相同型号检索，对照结果版本号、有效日期和引用链接。",
      "用内部员工和代理商账号分别提问，对照授权清单逐条检查结果、回答及引用链接，记录所有越权样例。",
    ];
    for (let [i, t] of tasks.entries()) {
      const [field, weight, must, question, standard, answer] = t;
      p.tests.push({
        field,
        weight,
        must,
        scores: [0, 1].map((k) => ({
          rating: i === 0 ? "满足" : "待验证",
          evidence: i === 0 ? "演练 · 已核对混合检索路径，命中率另行实测" : "",
          ref: 2 * i + k,
        })),
      });
      p.questions.push({
        protocol: i === 0 ? "retrieval-v1" : "manual",
        id: "Q0" + (i + 1),
        revision: 1,
        question,
        standard,
        method: methods[i],
        answer: answer || "",
        state: answer ? "已确认" : "待访谈",
        by: answer ? "演练 · 售后主管林女士" : "",
        priority: must ? "必须" : "建议",
        owner: p.owner,
        due: day(i + 1),
        ref: "S" + (i * 2 + 1) + " / S" + (i * 2 + 2),
      });
    }
    for (const [i, o] of Corpus.entries()) {
      const doc = { ...o, id: "D" + (i + 1), ver: 1, history: [] };
      p.docs.push(doc);
      p.cards.push({
        ...o,
        doc: i,
        kind: kinds[0],
        review: i < 7 ? "示例复核人" : "",
        note: i < 7 ? "演练 · 对照 2026-12-16 文档快照，采购前需再核对。" : "",
        excluded: false,
      });
    }
    p.costs = [
      { setup: 18000, monthly: 3600, unit: 0.035, ops: 16, hour: 150 },
      { setup: 32000, monthly: 2400, unit: 0.027, ops: 19, hour: 150 },
    ];
    p.volume = 60000;
    p.months = 12;
    p.sim = true;
    return [p];
  }
  function validate(p) {
    if (
      !Array.isArray(p.invalid) ||
      !Array.isArray(p.costs) ||
      p.costs.length !== 2 ||
      !p.costs.every((o) => o && typeof o === "object") ||
      !Number.isFinite(p.threshold) ||
      !Number.isFinite(p.seconds)
    )
      throw Error("工作区缺少成本、时间或审查字段");
    if (
      p.tests?.some(
        (t) =>
          !t.field ||
          !(t.weight > 0) ||
          !Array.isArray(t.scores) ||
          t.scores.length !== 2 ||
          t.scores.some((s) => !options.includes(s.rating)),
      )
    )
      throw Error("评分配置无效");
    if (
      p.docs?.some(
        (d) => !Array.isArray(d.history) || !Number.isFinite(d.ver),
      ) ||
      p.cards?.some(
        (c) => typeof c.claim !== "string" || !kinds.includes(c.kind),
      )
    )
      throw Error("资料版本或证据字段缺失");
    if (
      !Array.isArray(p.questions) ||
      p.questions.some((q) => !validQuestion(q)) ||
      new Set(p.questions.map((q) => q.id)).size !== p.questions.length
    )
      throw Error("访谈记录不完整、编号重复或修订记录无效");
    if (
      typeof p.a !== "string" ||
      typeof p.b !== "string" ||
      !p.a ||
      !p.b ||
      !Array.isArray(p.cards) ||
      !Array.isArray(p.docs) ||
      !Array.isArray(p.tests) ||
      p.cards.some((c) => !p.docs[c.doc] || typeof c.quote !== "string") ||
      p.docs.some((d) => !d.id || typeof d.text !== "string")
    )
      throw Error("调研项目的数据结构无效");
    if (p.costNeedsReview !== undefined && typeof p.costNeedsReview !== "boolean")
      throw Error("成本复核状态无效");
    if (p.catalog !== undefined || p.bundles !== undefined) {
      SolutionUI.validate(p);
      if (p.bundles?.[0] && p.bundles[1]) {
        const [left, right] = p.bundles.map((b) => JSON.stringify([...b.items].sort()));
        if (left === right || p.a.trim() === p.b.trim())
          throw Error("请检查重复的方案名称或组合。");
      }
    }
    if (typeof Discovery !== "undefined") Discovery.validate(p);
    if (typeof Design !== "undefined") Design.validate(p);
    if (p.studies !== undefined && (!Array.isArray(p.studies) ||
      !p.studies.every((s) => s && typeof s.topic === "string" && typeof s.raw === "string" &&
        Array.isArray(s.refs) && s.refs.every((ref) => ref && typeof ref.id === "string"))))
      throw Error("调研记录格式无效");
  }
  const fact = (c, p) => p.docs[c.doc];
  function audit(p) {
    const cards = p.cards.map((c) => ({
      ...c,
      field: c.excluded || c.kind !== kinds[0] ? "" : c.field,
      url: fact(c, p).url || "",
      text: fact(c, p).text,
      approved: !!c.review,
    }));
    const conflict = Sources.conflicts(cards),
      bad = new Set(conflict.flatMap((a) => [a.i, a.j]));
    const seen = new Set();
    return cards.map((c, i) => {
      const src = fact(c, p),
        exact = !!(c.quote.trim() && src.text.includes(c.quote)),
        fresh = Sources.freshness(src, p.threshold);
      const key = (c.url || src.id) + "|" + c.claim.trim(),
        duplicate = seen.has(key);
      if (!c.excluded) seen.add(key);
      const reason = c.excluded
        ? "已排除"
        : duplicate
          ? "重复条目"
          : c.kind !== kinds[0]
            ? c.kind
            : bad.has(i)
              ? "资料冲突"
              : !exact
                ? "引文缺失"
                : !c.review
                  ? "待复核"
                  : fresh.stale && !c.note
                    ? "需核时效"
                    : "已核实";
      return {
        exact,
        reason,
        fresh,
        ok: reason === "已核实",
        blocked: reason === "资料冲突" || reason === "引文缺失",
      };
    });
  }
  const color = (x) =>
    ({
      已核实: "green",
      资料冲突: "red",
      引文缺失: "red",
      待复核: "amber",
      需核时效: "amber",
      已确认: "green",
      待访谈: "amber",
      需追问: "amber",
      满足: "green",
      不满足: "red",
      部分满足: "amber",
      待验证: "gray",
    })[x] || "gray";
  const tag = (x) => chip(x, color(x));
  // 方案名称可以自定义，证据仍可按组合内的产品、服务或原厂商名称关联。
  const suppliers = (p, k) => p.bundles?.[k]
    ? SolutionUI.suppliers(p, k)
    : [[p.a, p.b][k]];
  const vendorOptions = (p, current) => [...new Set([
    ...suppliers(p, 0), ...suppliers(p, 1), "客户背景", current,
  ].filter(Boolean))];
  function score(p, k, checks = audit(p)) {
    const vendors = suppliers(p, k);
    let total = 0,
      yes = 0,
      unknown = 0,
      missing = [],
      veto = [];
    const cells = p.tests.map((t) => {
      const s = t.scores[k],
        w = Number(t.weight),
        ev = p.cards[s.ref];
      const valid =
        checks[s.ref]?.ok &&
        ev?.field === t.field &&
        vendors.includes(ev?.vendor) &&
        s.evidence?.trim();
      const rating = valid ? s.rating : "待验证";
      if (t.must && rating !== "满足")
        (rating === "待验证" ? missing : veto).push(t.field);
      total += w;
      if (rating === "待验证") unknown += w;
      if (rating === "满足") yes += w;
      if (rating === "部分满足") yes += w / 2;
      return rating;
    });
    return {
      total,
      lo: pct(yes, total),
      hi: pct(yes + unknown, total),
      missing,
      veto,
      cells,
      state: !total
        ? "未设置"
        : veto.length
          ? "必须项未满足"
          : missing.length
            ? "必须项待验证"
            : unknown
              ? "可继续评估"
              : "可提交评审",
    };
  }
  function cost(p, k, vol = p.volume) {
    if (p.costNeedsReview || vol == null) return null;
    const t = p.costs[k];
    return +t.setup + p.months * (+t.monthly + t.unit * vol + t.ops * t.hour);
  }
  const request = (p) => ({
    type: "analyst-1",
    task: "research",
    goal: p.goal,
    items: p.docs.map((d) => ({ id: d.id, text: d.text })),
  });
  const openQ = (p) => p.questions.filter((q) => q.state !== "已确认");
  const revisionOf = (q) => q.revision ?? 1;
  const questionLabel = (q) => q.id + " · 第 " + revisionOf(q) + " 版";
  const validRevision = (v) => Number.isSafeInteger(v) && v > 0;
  function validQuestion(q) {
    if (
      typeof q?.id !== "string" ||
      !q.id.trim() ||
      typeof q.question !== "string" ||
      !["answer", "standard", "state", "by", "priority", "ref", "owner", "due", "protocol", "method", "followup"]
        .every((k) => q[k] === undefined || typeof q[k] === "string") ||
      (q.revision !== undefined && !validRevision(q.revision)) ||
      (q.state === "已确认" &&
        !(q.answer?.trim() && q.by?.trim() && q.standard?.trim()))
    )
      return false;
    if (q.history === undefined) return true;
    return (
      Array.isArray(q.history) &&
      q.history.every(
        (old, i) =>
          old?.id === q.id &&
          validRevision(old.revision) &&
          old.revision === revisionOf(q) - q.history.length + i &&
          typeof old.operator === "string" &&
          typeof old.at === "string" &&
          Number.isFinite(Date.parse(old.at)) &&
          old.history === undefined &&
          validQuestion(old),
      )
    );
  }
  // 历史快照和交接单都只取这一版的业务字段，避免嵌套历史或附带内部备注。
  function questionSnapshot(q) {
    return {
      id: q.id,
      revision: revisionOf(q),
      question: q.question,
      answer: q.answer || "",
      standard: q.standard || "",
      method: q.method || "",
      followup: q.followup || "",
      priority: q.priority || "必须",
      state: q.state || "待访谈",
      by: q.by || "",
      owner: q.owner || "",
      due: q.due || "",
      ref: q.ref || "",
      protocol: q.protocol || "manual",
    };
  }
  function handoffFields(q) {
    // 交接保留执行方法。追问备注仅在访谈工作区及内部工作簿中使用。
    const { followup, ...fields } = questionSnapshot(q);
    return fields;
  }
  function packet(p) {
    return {
      type: "fieldbrief-handoff-2",
      ...(p.noExternal ? {noExternal: true} : {}),
      name: p.name + " · 验证",
      client: p.client,
      owner: p.owner,
      id: p.id,
      demo: !!p.demo,
      items: p.questions.map((q) => ({
        ...handoffFields(q),
        ref: (q.ref || "").replace(/\bS(\d+)\b/g, (t, num) => {
          const c = p.cards[num - 1];
          return c
            ? t + " " + fact(c, p).title + " " + (fact(c, p).url || "")
            : t;
        }),
      })),
    };
  }
  function compare(p, a) {
    const results = [score(p, 0, a), score(p, 1, a)];
    return table(
      ["客户条件", "权重", p.a, p.b, ""],
      p.tests.map((t, i) =>
        tr(
          "criterion:" + i,
          "<b>" + h(t.field) + "</b> " + (t.must ? chip("必须", "blue") : ""),
          h(t.weight),
          ...t.scores.map(
            (s, k) =>
              tag(results[k].cells[i]) +
              `<small>${p.cards[s.ref] ? h((a[s.ref]?.ok ? "" : "未核 · ") + "S" + (Number(s.ref) + 1) + " · " + cut(p.cards[s.ref].value || p.cards[s.ref].claim, 20)) : "未关联证据"}</small>`,
          ),
          ib("pencil", "criterion:" + i, "评估" + t.field),
        ),
      ),
    );
  }
  const cards = (p, arr, a) =>
    table(
      ["主张 / 出处", "比较对象", "维度", "证据状态", ""],
      arr.map((i) => {
        const c = p.cards[i],
          d = fact(c, p);
        return tr(
          "card:" + i,
          `<div class="maincell"><span class="mono">S${i + 1}</span>　<b>${h(cut(c.claim, 48))}</b><small>${h(cut(d.title, 30))} · ${h(d.date || "时间未知")}</small></div>`,
          h(c.vendor || "—"),
          h(c.field || "—"),
          tag(a[i].reason) + "<small>" + h(c.review ? "复核人 · " + c.review : "尚未人工确认") + "</small>",
          btn("核对", "card:" + i, "link", "chevron-right"),
        );
      }),
    );
  function view(t, p) {
    const a = audit(p),
      checked = a.filter((x) => x.ok).length,
      problems = a.filter((x) => x.blocked).length,
      stale = p.docs.filter(
        (d) => Sources.freshness(d, p.threshold).stale,
      ).length,
      okQ = p.questions.length - openQ(p).length;
    const inds = p.cards.map((_, i) => i),
      n = pct(checked, a.length);
    if (t === "home") {
      const rest = inds.filter((i) => !a[i].ok && !p.cards[i].excluded && !["分析推断", "待验证", "重复条目"].includes(a[i].reason));
      return (
        base(
          p.name,
          p.client + "　/　项目负责人 " + p.owner + (p.demo ? "　·　虚构客户与访谈，点击「新建项目」使用自己的资料" : ""),
          row(
            ...(suite && p.demo
              ? [btn("跟着演练", "tour", "light", "route")]
              : []),
            btn("导入已有研究包", "sdk", "", "file-input"),
            btn("添加资料", "addDoc", "primary", "plus"),
          ),
        ) +
        DesignUI.journey(p) +
        ResearchUI.home(p) +
        `<div class="hero"><div class="ring" style="background:conic-gradient(#c4b6ff ${n}%,#ffffff26 0)"><div>${n}%<small>已核占比</small></div></div><div class="grow">${row(chip("拜访准备"), chip(p.demo ? "模拟客户 · 公开资料" : "客户研究"))}<h2>${!a.length ? "先收集与客户问题相关的资料" : rest.length ? rest.length + " 条说法还需核对，暂不计入评分" : "已核实 " + checked + " 条事实，准备确认客户需求"}</h2><p>${h(p.a)} 与 ${h(p.b)}　·　${h(p.goal)}</p></div>${btn(!a.length ? (p.docs.length ? "查找原文" : "添加资料") : rest.length ? "核对下一条" : "准备访谈", !a.length ? (p.docs.length ? "go:sources" : "addDoc") : rest.length ? "card:" + rest[0] : "go:meet", "", "arrow-right")}</div>` +
        `<div class="stats">${stat("原始资料", p.docs.length + " 份", stale + " 份需留意来源时间", "files")}${stat("已核事实", checked + " 条", "共 " + a.length + " 条证据记录", "shield-check")}${stat("冲突或漏引", problems + " 条", "计入评分前需核对原文", "circle-alert", problems ? "hot" : "")}${stat("客户已确认", okQ + " 项", openQ(p).length + " 项需要跟进", "messages-square")}</div>` +
        panel(
          "方案覆盖情况",
          compare(p, a),
          btn("评分与成本", "go:matrix", "link", "arrow-right"),
        ) +
        panel(
          "下一步核查",
          cards(p, rest, a),
          btn("全部证据", "go:claims", "link", "arrow-right"),
        )
      );
    }
    if (t === "sources")
      return (
        base(
          "资料检索",
          "客户问到具体能力时，在本项目的需求文档、产品手册和调研资料中查找原句。选中原句后，可以送去复核。",
          row(
            btn("按主题调研", "go:home", "", "sparkles"),
            btn("调研记录 " + (p.studies?.length || 0), "research:history", "", "history"),
            btn("导入已有研究包", "sdk", "", "file-input"),
            btn("添加资料", "addDoc", "primary", "plus"),
          ),
        ) +
        panel(
          "",
          `<div class="pad stack"><form id="searchDocs" class="row"><div class="grow"><input name="keywords" aria-label="全文检索" placeholder="输入问题、参数或产品名，例如 权限" value="${h(query)}"></div><button class="bt primary">搜索原文</button></form>${query ? hits(p) : row(btn("试搜“权限”", "searchExample", "link", "search"), "<small>例如，代理商能看到内部价格吗？找到原文后，点「提取为主张」。</small>")}</div>`,
        ) +
        panel(
          "项目资料库 · " + p.docs.length,
          table(
            ["来源", "版本日期", "时效检查", "摘录数", ""],
            p.docs.map((d, i) =>
              tr(
                "source:" + i,
                "<b>" +
                  h(d.title) +
                  "</b><small>" +
                  h(d.id + " · v" + d.ver + " · " + d.text.length + " 字") +
                  "</small>",
                h(d.date || "未知"),
                chip(
                  Sources.freshness(d, p.threshold).label,
                  Sources.freshness(d, p.threshold).stale ? "amber" : "gray",
                ),
                p.cards.filter((c) => c.doc === i).length,
                btn("查看", "source:" + i, "link", "chevron-right"),
              ),
            ),
          ),
          btn("时效设置", "age", "link", "clock-3"),
        ) +
        note(
          "检索范围限当前已导入正文。更新时间未知、过旧或异常的资料，需要补充复核依据。",
        )
      );
    if (t === "claims") {
      const opts = [
        "",
        "待复核",
        "已核实",
        "引文缺失",
        "资料冲突",
        "分析推断",
        "待验证",
        "需核时效",
        "已排除",
        "重复条目",
      ];
      return (
        base(
          "证据复核",
          "核对准备写进方案的说法。点击「核对」，逐条检查出处、原句、版本和适用范围。证据不足时留作待验证。",
          row(
            btn("查找原文", "go:sources", "", "search"),
            btn("记录无效检索", "invalid"),
            btn(
              t0?.id === p.id ? "暂停计时" : "开始计时",
              "timer",
              "",
              "timer",
            ),
            chip(
              (p.seconds || 0) + " 秒" + (t0?.id === p.id ? " · 计时中" : ""),
            ),
            btn("新增主张", "card:new", "primary", "plus"),
          ),
        ) +
        note((p.demo ? "演练项目预置厂商文档摘录和示例复核记录。" : "原文来自你导入的资料或接收的调研来源。") +
          "例如，手册说管理员能设置权限，仍需用代理商账号实测能否看到内部价格。只将有原文依据且经人工核实的事实用于评分。") +
        panel(
          "",
          tabbar(
            opts
              .filter((key) => !key || a.some((t) => t.reason === key))
              .map((key) => [
                key,
                key || "全部",
                a.filter((t) => !key || t.reason === key).length,
              ]),
            filter,
          ) +
            cards(
              p,
              inds.filter((i) => !filter || a[i].reason === filter),
              a,
            ),
        ) +
        panel(
          "排除与无效检索记录",
          `<div class="pad">${p.invalid.map(h).join("<br>") || "暂无记录"}</div>`,
        )
      );
    }
    if (t === "library") return LibraryUI.panel(p);
    if (t === "design") return DesignUI.view(p);
    if (t === "matrix")
      return (
        base(
          "评分与成本",
          "根据客户问题搭配产品和服务，再用已复核的证据判断是否满足每项条件。",
          row(
            btn("选择更多维度", "solution:dimensions", "light", "plus"),
            btn("新增维度", "criterion:new", "", "plus"),
          ),
        ) +
        SolutionUI.overview(p) +
        `<div class="cards">${[0, 1]
          .map((k) => {
            const res = score(p, k, a);
            return panel(
              [p.a, p.b][k],
              `<div class="pad stack"><strong class="big">${res.total ? res.lo + " – " + res.hi + " 分" : "暂无评分"}</strong><div class="bar"><i style="width:${res.lo}%"></i><i style="opacity:.28;width:${res.hi - res.lo}%"></i></div><p>${h([...res.missing, ...res.veto].join("、") || "无未决必须项")}</p></div>`,
              chip(
                res.state,
                res.veto.length ? "red" : res.missing.length ? "amber" : "gray",
              ),
            );
          })
          .join("")}</div>` +
        panel("加权比较 · 点击行修改判断", compare(p, a)) +
        note(
          "权重自动归一。满足得满分、部分满足得一半、不满足得零分。待验证按零到满分展示区间。必须项未满足时，高总分无法抵消风险。",
        ) +
        costView(p)
      );
    if (t === "meet")
      return (
        base(
          "客户访谈",
          "先了解客户如何工作，再和客户确认怎样才算通过。只有已确认的需求才会进入方案设计。",
          row(
            btn("内部访谈底稿", "acceptance", "", "sheet"),
            btn("辅助复核", "advisor", "", "sparkles"),
            btn("新增问题", "question:new", "primary", "plus"),
          ),
        ) +
        Discovery.panel(p) +
        panel(
          "访谈跟进 · 已确认 " + okQ + " / " + p.questions.length,
          table(
            ["问题 / 拟验证条件", "责任人", "截止日期", "客户反馈", "状态", ""],
            p.questions.map((q, i) =>
              tr(
                "question:" + i,
                `<div class="maincell"><span class="mono">${h(questionLabel(q))}</span>　<b>${h(q.question)}</b><small>${h(cut(q.standard, 55))}</small></div>`,
                h(q.owner),
                h(q.due),
                h(cut(q.answer, 26) || "—"),
                tag(q.state),
                ib("pencil", "question:" + i, "更新访谈"),
              ),
            ),
          ),
          btn("设计解决方案", "go:design", "link", "arrow-right"),
        ) +
        note(
          "只有记录客户答复、确认人和可测试的标准后才能选“已确认”。客户版验收表不包含原话或确认人。",
        )
      );
    return (
      base(
        "拜访简报与交接",
        "事实、分析、待确认和客户答复分开交付。",
        row(
          btn("Excel", "book", "", "sheet"),
          btn("Markdown", "md", "", "download"),
          btn("打印", "print", "", "printer"),
        ),
      ) +
      DesignUI.handoffPanel(p) +
      panel(
        "仅交接需求 · 内部使用",
        `<div class="pad stack">${note("包含客户原话、确认人及出处，仅限已获授权的内部工作区。需减少披露时，请从方案设计交接。共 " + okQ + " 项已确认需求、" + openQ(p).length + " 项待澄清记录。调研结论不会直接变成验收承诺。")}${row(btn("导出交接单", "handout", "primary", "file-output"), ...(suite ? [btn("同步到 PoC Bridge", "connect", "light", "arrow-right")] : []), btn("回访客户", "go:meet"))}</div>`,
      ) +
      panel("", `<div class="pad"><pre>${h(report(p))}</pre></div>`)
    );
  }
  function costView(p) {
    if (p.costNeedsReview)
      return panel(
        "总持有成本 · 待复核",
        '<div class="pad">' + note("方案已变更，已暂停显示原成本。请逐项核对新组合的投入、用量及运维参数。", "amber") + "</div>",
        btn("核对成本参数", "cost", "", "sliders-horizontal"),
      );
    return panel(
      "总持有成本 · " + (p.months || 12) + " 个月",
      `<div class="pad stack">${
        p.volume != null
          ? table(
              ["月请求量", p.a, p.b, "差额绝对值"],
              [0.5, 1, 2].map((scale) => {
                const vol = Math.round(p.volume * scale);
                return tr(
                  "",
                  (scale === 1 ? "基准 · " : "") + vol.toLocaleString(),
                  money(cost(p, 0, vol)),
                  money(cost(p, 1, vol)),
                  money(Math.abs(cost(p, 0, vol) - cost(p, 1, vol))),
                );
              }),
            )
          : empty("填写两套方案的估算参数，查看不同用量下的成本。")
      }${note((p.sim ? "成本参数为教学假设，未使用官方报价。" : "以下按项目手填参数估算。") + "总成本 = 迁移投入 + 月数 ×（固定服务费 + 单次成本 × 月请求量 + 月运维工时 × 时薪）。实际方案需补齐地域、计费层级和数据传输等成本。")}</div>`,
      btn("调整成本参数", "cost", "", "sliders-horizontal"),
    );
  }
  function hits(p) {
    matches = Sources.search(p.docs, query, 20);
    return (
      matches
        .map(
          (t, i) =>
            `<article><b>${h(t.title)}</b><blockquote>${h(t.snippet)}</blockquote>${row(chip("字符 " + t.start + "–" + t.end, "gray"), btn("提取为主张", "candidate:" + i, "link", "plus"))}</article>`,
        )
        .join("") || empty("未命中当前资料，可尝试更换关键词。")
    );
  }
  function acceptanceSheet(p) {
    return {
      name: "需求验收表",
      rows: [
        ["编号", "需求或问题", "客户原话", "验收条件", "验证方法与留证要求", "待追问", "优先级", "负责人", "截止日期", "状态", "确认人及记录", "会议或出处", "修订号", "项目", "资料属性"],
        ...p.questions.map(q => [
          q.id, q.question, q.answer, q.standard, q.method || "", q.followup || "",
          q.priority, q.owner, q.due, q.state, q.by, q.ref, revisionOf(q),
          p.client + " · " + p.name, p.demo ? "合成演练" : q.state === "已确认" ? "客户已确认" : "草稿，待客户确认",
        ]),
      ],
    };
  }
  function sheets(p) {
    const a = audit(p),
      scores = [0, 1].map((k) => score(p, k, a));
    return [
      {
        name: "证据与出处",
        rows: [
          [
            "编号",
            "结论",
            "状态",
            "作者或厂商",
            "出处",
            "原句",
            "链接",
            "日期",
            "复核人",
            "说明",
          ],
          ...p.cards.map((c, i) => [
            i + 1,
            c.claim,
            a[i].reason,
            c.vendor,
            fact(c, p).title,
            c.quote,
            fact(c, p).url,
            fact(c, p).date,
            c.review,
            c.note,
          ]),
        ],
      },
      {
        name: "比较矩阵",
        rows: [
          ["维度", "权重", "必须", p.a, "依据", p.b, "依据"],
          ...p.tests.map((t, i) => [
            t.field,
            t.weight,
            t.must ? "是" : "否",
            ...scores.flatMap((s, k) => [s.cells[i], t.scores[k].evidence]),
          ]),
        ],
      },
      acceptanceSheet(p),
      {
        name: "访谈清单",
        rows: [
          [
            "编号",
            "问题",
            "负责人",
            "时间",
            "状态",
            "答复",
            "确认人",
            "验收条件",
            "证据",
            "修订号",
            "优先级",
          ],
          ...p.questions.map((q) => [
            q.id,
            q.question,
            q.owner,
            q.due,
            q.state,
            q.answer,
            q.by,
            q.standard,
            q.ref,
            revisionOf(q),
            q.priority,
          ]),
        ],
      },
      {
        name: "成本假设",
        rows: [
          [
            "方案",
            "切换投入",
            "月固定",
            "每次调用",
            "月工时",
            "时薪",
            "月请求",
            "月数",
            "总成本",
            "备注",
          ],
          ...[0, 1]
            .filter(() => p.volume != null)
            .map((k) => {
              if (p.costNeedsReview)
                return [[p.a, p.b][k], ...Array(8).fill(""), "方案已变更，成本待复核"];
              let t = p.costs[k];
              return [
                [p.a, p.b][k],
                t.setup,
                t.monthly,
                t.unit,
                t.ops,
                t.hour,
                p.volume,
                p.months,
                cost(p, k),
                p.sim ? "演练假设" : "手动估算",
              ];
            }),
        ],
      },
      ...(p.bundles?.some(Boolean) ? [{
        name: "方案组合",
        rows: [
          ["方案", "产品或服务", "类型", "产品线", "目录覆盖条件", "适用场景", "目录加权覆盖", "匹配理由与缺口"],
          ...SolutionUI.rows(p),
        ],
      }] : []),
    ];
  }
  function bundleReport(p) {
    if (!p.bundles?.some(Boolean)) return [];
    const rows = SolutionUI.rows(p);
    return [
      "## 方案组合与拟交付范围",
      "覆盖率依据产品与服务目录计算。产品能力还需核对证据和实际测试。",
      ...[p.a, p.b].flatMap((title) => {
        const items = rows.filter((r) => r[0] === title);
        if (!items.length) return [];
        return [
          "### " + title + " · " + items[0][6],
          items[0][7],
          ...items.map(([, name, type, line, caps, description]) =>
            "- " + name + "（" + line + " · " + type + "）　" + caps + "　" + description),
        ];
      }),
    ];
  }
  function report(p) {
    const a = audit(p);
    return [
      "# " + p.client + " · " + p.name,
      p.goal + (p.demo ? "（模拟商机，官方资料仅供产品对照）" : ""),
      ...["已核实", "分析推断", "待验证"].flatMap((group) => [
        "## " + group,
        ...p.cards.flatMap((c, i) => {
          const s = a[i],
            d = fact(c, p);
          if (
            c.excluded ||
            s.reason === "重复条目" ||
            (s.ok ? "已核实" : c.kind === "分析推断" ? c.kind : "待验证") !==
              group
          )
            return [];
          return [
            "- S" +
              (i + 1) +
              " " +
              c.claim +
              "（" +
              s.reason +
              "）\n  " +
              (s.exact ? "「" + c.quote + "」" : "缺可核原句") +
              "　" +
              d.title +
              " · " +
              (d.date || "未知") +
              " " +
              (d.url || "") +
              " " +
              (c.note || ""),
          ];
        }),
      ]),
      ...bundleReport(p),
      "## 选型边界",
      ...(p.costNeedsReview ? ["方案已变更，成本待复核。"] : []),
      ...[0, 1].map((k) => {
        const s = score(p, k, a);
        return (
          [p.a, p.b][k] +
          "　" +
          s.state +
          "　" +
          s.lo +
          "–" +
          s.hi +
          " 分　" +
          [...s.veto, ...s.missing].join("、") +
          (p.volume != null && !p.costNeedsReview
            ? "　" +
              p.months +
              " 个月估算 " +
              money(cost(p, k)) +
              (p.sim ? "（合成假设）" : "（手填）")
            : "")
        );
      }),
      "## 客户确认与实施条件",
      ...p.questions.map(
        (q) =>
          "- " +
          questionLabel(q) +
          " · " +
          q.priority +
          " · " +
          q.state +
          " · " +
          q.question +
          "　" +
          (q.answer || "待访谈") +
          "　" +
          q.by +
          "\n  拟验收　" +
          q.standard +
          "　" +
          q.owner +
          " · " +
          q.due +
          (q.method ? "\n  验证方法　" + q.method : "") +
          (q.followup ? "\n  待追问　" + q.followup : ""),
      ),
      "## 审核记录",
      "计时 " + p.seconds + " 秒 · 无效检索 " + p.invalid.length + " 项",
    ].join("\n\n");
  }
  function editCard(p, x, seed = {}) {
    if (!p.docs.length) return act("addDoc", null, null, null, p);
    const c = p.cards[x] || {
      kind: kinds[0],
      claim: "",
      quote: "",
      doc: 0,
      ...seed,
    };
    const source = fact(c, p);
    const candidates = p.cards.flatMap((o, i) =>
      o.field &&
      o.field === c.field &&
      o.vendor === c.vendor &&
      i != x &&
      !o.excluded
        ? ["S" + (i + 1) + " · " + o.value]
        : [],
    );
    const focus = () => {
      const d = p.docs[$("[name=doc]").value],
        q = $("[name=quote]").value.trim(),
        pos = q ? d.text.indexOf(q) : -1;
      $("#quoteview").innerHTML =
        `<div>${row(link(d.url), chip(Sources.freshness(d, p.threshold).label, "gray"), pos >= 0 ? chip("逐字命中 · " + pos, "green") : chip("引文未命中", "red"))}<blockquote>${pos < 0 ? h(cut(d.text, 350)) : h(d.text.slice(Math.max(0, pos - 80), pos)) + "<mark>" + h(q) + "</mark>" + h(d.text.slice(pos + q.length, pos + q.length + 100))}</blockquote></div>`;
    };
    modal(
      x === "new" ? "建立证据卡" : "S" + (+x + 1) + " · 核对证据",
      input("结论或假设", "claim", c.claim, "area") +
        columns(
          input("类型", "kind", c.kind, kinds),
          input("方案、产品或服务", "vendor", c.vendor, vendorOptions(p, c.vendor)),
        ) +
        columns(
          opt("同口径指标 · 含版本或地域", "field", c.field),
          opt("取值与单位", "value", c.value),
        ) +
        input(
          "资料来源",
          "doc",
          c.doc,
          p.docs.map((d, i) => [i, d.title]),
        ) +
        opt("逐字引文", "quote", c.quote, "area") +
        '<div id="quoteview"></div>' +
        (candidates.length
          ? note("同口径　" + candidates.join("，"), "amber")
          : "") +
        opt("判断依据 · 排除或来源过期须填", "note", c.note, "area") +
        input("本次操作", "reviewMode", "仅保存待核", [
          "仅保存待核",
          "已核原文和适用范围",
          "排除并说明原因",
        ]) +
        note("保存修改会使相关方案评分退回待验证，请在评分与成本中重新确认判断。") +
        (p.cards[x]
          ? btn("从这条证据拟访谈问题", "ask:" + x, "light", "messages-square")
          : ""),
      "保存证据",
      (v) =>
        change(
          "更新证据 · " + cut(v.claim, 25),
          (d) => {
            const mode = v.reviewMode;
            delete v.reviewMode;
            v.doc = +v.doc;
            v.review = mode === "已核原文和适用范围" ? who() : "";
            v.excluded = mode === "排除并说明原因";
            if (v.excluded && !v.note) throw Error("排除资料需记录原因");
            const id = x === "new" ? d.cards.length : +x;
            if (
              p.cards[id] &&
              [
                "doc",
                "claim",
                "quote",
                "vendor",
                "field",
                "value",
                "kind",
              ].some((k) => p.cards[id][k] !== v[k])
            )
              for (const t of d.tests)
                for (const s of t.scores) if (s.ref == id) s.rating = "待验证";
            d.cards[id] = v;
            const a = audit(d)[id];
            if (v.review && !a.ok)
              throw Error(
                "不能列为事实 · " +
                  a.reason +
                  "。请检查原文、时效说明和冲突，或仅保存待核。",
              );
          },
          "claims",
        ),
      "drawer",
    );
    $("[name=doc]").onchange = focus;
    $("[name=quote]").oninput = focus;
    focus();
  }
  const terms = {
    question: "问题",
    answer: "客户原话",
    standard: "验收条件",
    method: "验证方法",
    priority: "优先级",
  };
  const revisionFields = { ...terms, followup: "待追问", state: "状态", by: "确认记录" };
  const changedFields = (before, after) =>
    Object.keys(revisionFields).filter((key) => (before[key] || "") !== (after[key] || ""));
  function withdrawConfirmation(before, after) {
    if (before?.state !== "已确认") return false;
    return (
      after.state !== "已确认" ||
      !after.by ||
      (after.by === before.by.trim() &&
        Object.keys(terms).some((k) => after[k] !== (before[k] || "")))
    );
  }
  function reviseQuestion(previous, values) {
    const before = previous && questionSnapshot(previous);
    const next = questionSnapshot(values);
    next.revision = before ? before.revision : 1;
    next.protocol =
      before && before.standard === next.standard ? before.protocol : "manual";
    if (withdrawConfirmation(before, next)) {
      next.state = "需追问";
      next.by = "";
    }
    if (next.state === "已确认" && !(next.answer && next.standard && next.by))
      throw Error("需要客户原话、验收条件和确认人");
    next.history = previous?.history || [];
    if (before && changedFields(before, next).length) {
      if (!validRevision(++next.revision)) throw Error("访谈修订号超出范围");
      next.history = [...next.history, { ...before, operator: who(), at: now() }];
    }
    return next;
  }
  function questionHistory(q) {
    if (!q.history?.length) return "";
    const records = q.history.map((old, i) => {
      const next = q.history[i + 1] || q;
      const changed = changedFields(old, next)
        .map((key) => revisionFields[key])
        .join("、");
      const time = new Date(old.at).toLocaleString("zh-CN", { hour12: false });
      return `<article><b>第 ${h(old.revision)} 版 → 第 ${h(next.revision)} 版</b>
        <small>${h(time)} · ${h(old.operator)} 修改了${h(changed)}</small>
        <blockquote>${h(old.question)}\n客户原话　${h(old.answer || "未记录")}\n验收条件　${h(old.standard || "未记录")}
验证方法　${h(old.method || "未记录")}
待追问　${h(old.followup || "无")}</blockquote>
        <p>原记录　${h(old.priority)} · ${h(old.state)} · ${h(old.by || "未确认")}</p>
        <small>${h(old.owner)} · ${h(old.due)} · ${h(old.ref || "无关联证据")}</small></article>`;
    });
    return `<details><summary>修订历史 · ${records.length} 次</summary>
      <div class="stack"><small>每次变更前的记录仅保存在工作区，交接单只含当前版本。</small>${records.reverse().join("")}</div></details>`;
  }
  function question(p, x, candidate) {
    const q = p.questions[x] || {
      id: "Q" + String(p.questions.length + 1).padStart(2, "0"),
      owner: p.owner,
      due: day(7),
      state: "待访谈",
      priority: "必须",
      ...candidate,
    };
    modal(
      "访谈记录 · " + questionLabel(q),
      questionHistory(q) +
        (q.state === "已确认"
          ? note("改动问题、客户原话、验收条件、验证方法或优先级后，请更新确认人和会议记录。沿用原记录或撤回确认时，保存后将转为需追问。")
          : "") +
        input("要向客户确认的问题", "question", q.question, "area") +
        columns(
          input("负责人", "owner", q.owner),
          input("日期", "due", q.due, "date"),
        ) +
        columns(
          input("优先级", "priority", q.priority, ["必须", "建议"]),
          opt("证据编号或出处", "ref", q.ref),
        ) +
        opt("客户原话", "answer", q.answer, "area") +
        opt("明确的验收条件", "standard", q.standard, "area") +
        opt("验证方法与留证要求 · 随交接单传递", "method", q.method, "area") +
        opt("待追问 · 不随交接单传递", "followup", q.followup, "area") +
        opt("确认人、时间与会议记录", "by", q.by) +
        input("状态", "state", q.state, ["待访谈", "需追问", "已确认"]) +
        '<div id="confirmationPreview" role="status" hidden></div>',
      "保存访谈",
      (v) => {
        const next = reviseQuestion(p.questions[x], { ...v, id: q.id });
        const feedback =
          q.state === "已确认" && next.state === "需追问"
            ? "需追问，旧确认记录已移入历史"
            : next.state;
        return change(
          "访谈 " + questionLabel(next) + " · " + feedback,
          (d) => (d.questions[x === "new" ? d.questions.length : +x] = next),
          "meet",
        );
      },
      "drawer",
    );
    if (q.state === "已确认") {
      const form = $("#dialogform");
      const preview = $("#confirmationPreview");
      preview.innerHTML = note("保存后将转为需追问。旧确认记录将移入历史，不随交接单发送。", "amber");
      form.oninput = () => {
        const draft = Object.fromEntries(
          Object.keys(revisionFields).map((key) => [
            key,
            (form.elements.namedItem(key)?.value || "").trim(),
          ]),
        );
        preview.hidden = !withdrawConfirmation(q, draft);
      };
    }
  }
  function criterion(p, x) {
    const t = p.tests[x] || { field: "", scores: [{}, {}], weight: 10 };
    const checks = audit(p);
    const allowed = [suppliers(p, 0), suppliers(p, 1)];
    modal(
      "评估客户条件",
      input("比较维度", "field", t.field) +
        columns(
          input("相对权重", "weight", t.weight, "number", 'min="1" max="1000"'),
          input("是否必须", "must", t.must ? "必须" : "建议", ["必须", "建议"]),
        ) +
        columns(
          ...[p.a, p.b].map((vendor, k) => {
            const s = t.scores[k];
            const refs = p.cards.flatMap((c, i) =>
              allowed[k].includes(c.vendor) && checks[i].ok
                ? [
                    [
                      i,
                      "S" +
                        (i + 1) +
                        " · " +
                        c.vendor +
                        " · " +
                        (c.field || "未填指标") +
                        " · " +
                        cut(c.claim, 38),
                    ],
                  ]
                : [],
            );
            return `<article class="stack"><h3>${h(vendor)}</h3>${opt("已核实的资料", "ref" + k, s.ref, [[-1, "未关联"], ...refs])}${input("符合程度", "rate" + k, score(p, k).cells[x] || "待验证", options)}${opt("适用前提与判断理由", "why" + k, s.evidence, "area")}</article>`;
          }),
        ) +
        note(
          "先核对事实，再评价该产品对本条客户要求的满足程度。管理操作权限和检索结果权限应分别核实。",
        ),
      "保存评估",
      (v) =>
        change("更新比较维度 " + v.field, (d) => {
          const scores = [0, 1].map((k) => ({
            rating: v["rate" + k],
            evidence: v["why" + k],
            ref: Number(v["ref" + k]),
          }));
          if (
            scores.some((s) => s.ref >= 0 && p.cards[s.ref]?.field !== v.field)
          )
            throw Error(
              "证据的指标必须与本维度一致。请改选同维度证据或先取消关联。",
            );
          if (scores.some((s, k) => s.ref >= 0 &&
            (!checks[s.ref]?.ok || !allowed[k].includes(p.cards[s.ref]?.vendor))))
            throw Error("请使用本方案、所属产品线或已选产品与服务的已核实证据。");
          if (
            scores.some(
              (s) => s.rating !== "待验证" && (s.ref < 0 || !s.evidence),
            )
          )
            throw Error("非待验证评级必须关联已核实的资料并注明理由");
          d.tests[x === "new" ? p.tests.length : +x] = {
            weight: +v.weight,
            field: v.field,
            must: v.must === "必须",
            scores,
          };
        }),
      "wide",
    );
  }
  function loadSdk(p, j) {
    if (j.type !== "fieldbrief-1" || !Array.isArray(j.cards) || !j.cards.length)
      throw Error("调研包无有效资料");
    modal(
      "导入研究包",
      note(
        "上游 · " +
          j.engine +
          "　" +
          j.cards.length +
          " 条候选，均需人工审核。",
      ) +
        input("默认所属对象，可逐条更改", "vendor", "客户背景", vendorOptions(p)) +
        `<details><summary>查看未核草稿</summary><pre>${h(j.raw)}</pre></details>`,
      "导入并复核",
      (v) =>
        change(
          "导入 GPT Researcher 资料",
          (d) => {
            for (const c of j.cards) {
              let doc = d.docs.findIndex(
                (o) => o.url === c.url && o.text === c.text,
              );
              if (doc < 0) {
                doc = d.docs.length;
                d.docs.push({
                  title: String(c.title || "未命名"),
                  url: String(c.url || ""),
                  text: String(c.text || ""),
                  date: String(c.date || ""),
                  ver: 1,
                  id: uid(),
                  history: [],
                });
              }
              d.cards.push({
                doc,
                claim: String(c.claim || "待归纳"),
                field: String(c.field || ""),
                value: String(c.value || ""),
                kind: kinds.includes(c.kind) ? c.kind : "待验证",
                quote: String(c.quote || ""),
                review: "",
                vendor: v.vendor,
              });
            }
            d.invalid.push(...(j.invalid || []).map(String));
            d.advice = [];
          },
          "claims",
        ),
    );
  }
  function act(cmd, x, y, z, p) {
    switch (cmd) {
      case "discovery":
        return Discovery.action(p,x,y,z);
      case "library":
        return LibraryUI.action(p,x,y,z);
      case "design":
        return DesignUI.action(p,x,y,z);
      case "solution":
        return SolutionUI.action(p, x, y);
      case "acceptance":
        if (!p.questions.length) throw Error("请先整理纪要或新增访谈问题");
        return save(p.name + "-内部访谈底稿.xlsx", OfficeIO.xlsx([acceptanceSheet(p)]));
      case "interview":
        return InterviewUI.action(p, x, y);
      case "searchExample":
        query = "权限";
        return render();
      case "research":
        return ResearchUI.action(p, x, y);
      case "new":
        return modal(
          "新建售前项目",
          commonProject() +
            input("要支持的客户决策", "goal", "", "area") +
            '<details><summary>已知备选方案时填写</summary>' + columns(
              input("备选方案 A", "a", "方案 A"),
              input("备选方案 B", "b", "方案 B"),
            ) + '</details>' + note("请优先使用项目代号。新项目默认限制外部 AI，可在侧栏「资料隐私」调整。"),
          "建立项目",
          (v) => {
            if (v.a === v.b) throw Error("两套方案需要不同名称");
            t0 = null;
            return addProject(blank({...v, noExternal:true}), "新建项目", "meet");
          },
        );
      case "sdk":
        return modal(
          "导入已有研究包",
          note("需要新调研？在首页输入公开主题，选择 AI 联网调研。已有 Fieldbrief 格式的研究包也可直接导入。") +
            btn("按主题调研", "go:home", "light", "sparkles") +
            btn("选择研究包 JSON", "sdkin", "primary", "upload"),
        );
      case "sdkin":
        return jsonFile((j) => loadSdk(p, j));
      case "addDoc":
        return modal(
          "添加资料 · " + p.name,
          note("可添加已获授权的需求文档、产品说明书、会议纪要等。提取的正文保存在本项目的「资料检索 → 项目资料库」，请另行保管原文件。" +
            (Team.online ? "团队工作区成员可见。" : "当前保存在浏览器，建议定期备份。")) +
          "<small>支持 DOCX、XLSX、CSV、TSV、Markdown 和纯文本。PDF、图片或扫描件请先提取文字。只填网址不会自动抓取正文。</small>" +
          btn(
            "选择 Word、Excel、Markdown 或文本",
            "loadDoc",
            "",
            "file-input",
          ) +
            opt("默认标题", "title") +
            columns(
              opt("来源网址", "url", "", "url"),
              opt("来源日期", "date", "", "date"),
            ) +
            input(
              "正文 · 多文档可用单独一行 --- 分隔",
              "text",
              "",
              "area",
              'style="min-height:190px"',
            ),
          "导入资料库",
          (v) => {
            const docs = Sources.importText(v.text, v);
            return change(
              "导入 " + docs.length + " 份资料",
              (d) => {
                const fresh = docs.filter(
                  (o) =>
                    !d.docs.some((a) => a.text === o.text && a.url === o.url),
                );
                if (!fresh.length)
                  throw Error("已存在相同来源及正文，或未发现可导入的资料。");
                d.docs.push(
                  ...fresh.map((o) => ({
                    ...o,
                    id: uid(),
                    history: [],
                    ver: 1,
                  })),
                );
                d.advice = [];
              },
              "sources",
            );
          },
        );
      case "loadDoc":
        return pick(".docx,.xlsx,.csv,.txt,.md,.tsv", (txt, name) => {
          $("[name=text]").value = txt;
          $("[name=title]").value = name;
        });
      case "source": {
        const d = p.docs[x];
        matches = Sources.extract(d, 12);
        return modal(
          d.title,
          row(
            chip("v" + d.ver),
            h(d.date),
            link(d.url),
            btn("比对新版本", "revise:" + x, "light", "git-branch"),
          ) +
            `<details><summary>查看当前正文与旧版（${d.history.length}）</summary><pre>${h(d.text)}</pre>${d.history.map((o) => `<details><summary>v${h(o.ver)} · ${h(o.date)}</summary><pre>${h(o.text)}</pre></details>`).join("")}</details><h3>提取候选原句</h3>` +
            matches
              .map(
                (t, i) =>
                  `<article>${h(t.quote)}<small>字符 ${t.start}–${t.end} · 第 ${t.line} 行</small>${btn("建立证据卡", "candidate:" + i, "link", "plus")}</article>`,
              )
              .join(""),
          "",
          null,
          "drawer",
        );
      }
      case "revise": {
        const d = p.docs[x];
        return modal(
          "比对修订",
          input("当前版本日期", "date", day(), "date") +
            input(
              "用新版本正文替换下方内容",
              "text",
              d.text,
              "area",
              'style="min-height:220px"',
            ),
          "预览差异",
          (v) => {
            const diff = Sources.diff(d, v);
            modal(
              "新旧资料差异",
              note(
                "此操作会保留旧版正文，并撤回本来源的所有复核和关联评级。",
                "amber",
              ) +
                `<b>新增 ${diff.added.length} · 移除 ${diff.removed.length} · 保留 ${diff.unchanged}</b><pre>${h([...diff.added.map((a) => "+ " + a), ...diff.removed.map((a) => "− " + a)].join("\n"))}</pre>`,
              "发布并重审",
              () =>
                change(
                  "更新资料 " + d.title,
                  (o) => {
                    const a = o.docs[x];
                    a.history.push({ ver: a.ver, text: a.text, date: a.date });
                    a.ver++;
                    a.date = v.date;
                    a.text = v.text;
                    o.advice = [];
                    o.cards.forEach((c, i) => {
                      if (c.doc == x) {
                        c.review = "";
                        for (const t of o.tests)
                          for (const s of t.scores)
                            if (s.ref == i) s.rating = "待验证";
                      }
                    });
                  },
                  "claims",
                ),
            );
          },
        );
      }
      case "age":
        return modal(
          "资料时效",
          input(
            "复核周期（天）",
            "n",
            p.threshold,
            "number",
            'min="1" max="3650"',
          ),
          "保存",
          (v) => change("调整时效检查周期", (d) => (d.threshold = +v.n)),
        );
      case "candidate": {
        const t = matches[x];
        return editCard(p, "new", {
          doc: p.docs.findIndex((d) => d.id === t.docId),
          claim: t.quote,
          quote: t.quote,
          value: t.value,
          field: t.field,
        });
      }
      case "card":
        return editCard(p, x);
      case "invalid":
        return modal(
          "无效检索记录",
          input("关键词与无效原因", "reason", query, "area"),
          "登记",
          (v) => change("记录无效检索", (d) => d.invalid.push(v.reason)),
        );
      case "criterion":
        return criterion(p, x);
      case "ask":
        return question(p, "new", {
          ref: "S" + (+x + 1),
          question:
            "贵团队上次遇到“" +
            (p.cards[x].field || cut(p.cards[x].claim, 22)) +
            "”相关需求时，具体是怎样处理的？",
        });
      case "question":
        return question(p, x);
      case "timer":
        if (!t0 || t0.id !== p.id) {
          t0 = { id: p.id, at: Date.now() };
          return render();
        }
        {
          let sec = Math.floor((Date.now() - t0.at) / 1000);
          t0 = null;
          return change(
            "登记核查用时 " + sec + " 秒",
            (d) => (d.seconds += sec),
          );
        }
      case "cost": {
        const num = (label, k, v) =>
          input(
            label,
            k,
            v ?? 0,
            "number",
            'min="0" max="1000000000" step="any"',
          );
        return modal(
          "两套方案的总持有成本",
          (p.costNeedsReview
            ? note("下方保留上一版参数。请核对新组合的服务范围和费用，确认后才会重新显示总成本。", "amber")
            : "") +
          note(
            "金额单位为人民币。演练中的数字为假设，实际报价应覆盖相同范围和服务等级。",
          ) +
            columns(
              input(
                "月请求量",
                "volume",
                p.volume || 0,
                "number",
                'min="0" max="1000000000"',
              ),
              input(
                "评估月数",
                "months",
                p.months || 12,
                "number",
                'min="1" max="120"',
              ),
            ) +
            columns(
              ...[p.a, p.b].map(
                (v, k) =>
                  `<article class="stack"><h3>${h(v)}</h3>${Object.entries({
                    setup: "一次性迁移投入",
                    monthly: "每月固定服务费",
                    unit: "单次请求成本",
                    ops: "月运维工时",
                    hour: "每小时综合成本",
                  })
                    .map(([a, l]) => num(l, a + k, p.costs[k][a]))
                    .join("")}</article>`,
              ),
            ),
          p.costNeedsReview ? "确认参数并计算成本" : "计算成本",
          (v) =>
            change("调整成本假设", (d) => {
              d.costNeedsReview = false;
              d.volume = +v.volume;
              d.months = +v.months;
              d.costs = [0, 1].map((k) =>
                Object.fromEntries(
                  ["setup", "monthly", "unit", "ops", "hour"].map((key) => [
                    key,
                    +v[key + k],
                  ]),
                ),
              );
            }),
          "wide",
        );
      }
      case "handout":
      case "connect": {
        if (!p.questions.length) throw Error("请先登记访谈问题");
        const j = packet(p);
        if ((!p.demo || p.noExternal) && !confirm("这份内部交接单包含客户原话、确认人和资料出处。仅限授权人员使用。确认继续？如需减少披露，请取消并从方案设计交接。")) return;
        if (cmd === "handout") return save("fieldbrief-handoff.json", j);
        return loadApp("bridge").then(() => Bridge.handoff(j));
      }
    }
  }
  return {
    id: "field",
    brand: "Fieldbrief",
    nav,
    seed,
    validate,
    view,
    act,
    request,
    sheets,
    report,
    score,
    audit,
    cost,
    packet,
    reviseQuestion,
    search: (p) => [
      ...p.cards.map((c, i) => [c.claim, "card:" + i]),
      ...p.questions.map((q, i) => [q.question, "question:" + i]),
      ...p.docs.map((d, i) => [d.title, "source:" + i]),
    ],
    get help() {
      return (
        note(
          "先在「客户访谈」下载拜访提纲。整理纪要后发出澄清表，导回反馈，核实客户意见后逐条确认标准。客户版验收表仅列已确认项。",
        ) +
        note(
          "把公司目录导入「产品与服务」，在「方案设计」核对权重并生成候选，选择一套发起 PoC。目录分只表示能力匹配，实际效果仍需测试。涉及客户资料先检查「资料隐私」。",
        )
      );
    },
  };
})();
