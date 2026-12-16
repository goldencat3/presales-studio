const Research = (() => {
  const types = ["候选事实", "分析推断", "待验证"];
  function card(
    claim = "",
    title = "",
    url = "",
    quote = "",
    field = "",
    value = "",
    kind = types[0],
    date = "未知",
    text = quote,
  ) {
    return {
      claim,
      title,
      url,
      quote,
      field,
      value,
      kind,
      date,
      text,
      approved: false,
      excluded: false,
      note: "",
    };
  }
  const bohr = "https://www.bohrium.com/bohrscience";
  const app = "https://learn.microsoft.com/en-us/azure/app-service/overview";
  const vm =
    "https://learn.microsoft.com/en-us/azure/virtual-machines/overview";
  const samples = [
    [
      "深势科技 · 玻尔科研助手",
      "客户拜访",
      "了解科研文献检索和证据核查中的协作机会",
      [
        card(
          "玻尔公开介绍 SciMaster 支持文献与专利检索。",
          "玻尔 · 科学空间",
          bohr,
          "SciMaster 会检索文献与专利",
          "玻尔 · 调研",
          "文献及专利",
          types[0],
          "未知",
          "提出研究问题，SciMaster 会检索文献与专利，帮你找出共识、争议和空白，并给出可以继续验证的假设。",
        ),
        card(
          "官网列出检查引用、数据和结论一致性的能力。",
          "玻尔 · 成果与审查",
          bohr,
          "检查引用、数据和结论是否一致",
          "玻尔 · 审查",
          "一致性检查",
        ),
        card(
          "科研团队可能愿意用核查时间衡量引用功能的价值。",
          "访谈假设",
          bohr,
          "关键证据带有来源",
          "",
          "",
          types[1],
        ),
        card(
          "客户已确定私有部署预算。",
          "待澄清的采购假设",
          bohr,
          "",
          "",
          "",
          types[0],
          "未知",
          "关键证据带有来源",
        ),
      ],
    ],
    [
      "Azure App Service 与虚拟机",
      "竞品比较",
      "比较下载门户的托管边界与迁移前提",
      [
        card(
          "App Service 支持托管 Web 应用和 REST API。",
          "Microsoft Learn · App Service",
          app,
          "Azure App Service is a platform that lets you run web applications, mobile back ends, and RESTful APIs without worrying about managing the underlying infrastructure.",
          "App Service · 运维",
          "平台管理基础设施",
          types[0],
          "2026-08-18",
        ),
        card(
          "Azure VM 仍需用户承担软件配置与补丁等维护。",
          "Microsoft Learn · VM",
          vm,
          "you still need to maintain the virtual machine by performing tasks, such as configuring, patching, and installing the software that runs on it.",
          "Azure VM · 运维",
          "用户维护虚拟机",
          types[0],
          "2026-10-20",
        ),
        card(
          "若下载模块兼容托管运行时，可先试 App Service。",
          "分析假设",
          app,
          "App Service supports a variety of web stacks",
          "",
          "",
          types[1],
        ),
        card(
          "原应用是否依赖系统驱动与共享目录？",
          "依赖清单",
          "",
          "",
          "",
          "",
          types[2],
        ),
      ],
    ],
    [
      "海岬云 · 试用条款冲突",
      "竞品比较",
      "核实相同版本与地区的留存期限。以下来源均为虚构。",
      [
        card(
          "试用版留存 7 天。",
          "模拟产品页",
          "https://example.org/demo/a",
          "试用版留存 7 天",
          "海岬云 · 试用期留存",
          "7天",
        ),
        card(
          "试用版留存 30 天。",
          "模拟渠道页",
          "https://example.org/demo/b",
          "试用版留存 30 天",
          "海岬云 · 试用期留存",
          "30天",
        ),
      ],
    ],
    ["", "客户拜访", "", []],
  ];
  function create(i = 0) {
    const [topic, mode, scene, cards] = structuredClone(samples[i]);
    return {
      topic,
      mode,
      scene,
      cards,
      engine: i === 3 ? "手工资料" : "本地样本",
      fetched: "未知",
      raw: "",
      invalid: [],
      config: {},
      questions: "",
      conditions: "",
      reviewer: "",
      edits: [],
      seconds: 0,
    };
  }
  const plans = (s) =>
    s.mode === "客户拜访"
      ? [
          "核查 " + s.topic + " 的官方业务与近期动态",
          "查找与“" + s.scene + "”相关的一手证据",
          "核实系统边界、决策人和未公开的约束",
        ]
      : [
          "列出 " + s.topic + " 的同口径比较项",
          "对照 " + s.scene + " 的官方说明与限制",
          "检查版本、地域、计费方式和落地条件",
        ];
  const norm = (x) =>
    String(x || "")
      .toLowerCase()
      .replace(/\s+/g, "");
  function canonical(u) {
    try {
      let url = new URL(u);
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return "";
      url.hash = "";
      return url.href;
    } catch {
      return "";
    }
  }
  function audit(cards) {
    const fields = new Map(),
      seen = new Set();
    for (const c of cards) {
      if (
        c.excluded ||
        c.kind !== types[0] ||
        !c.field.trim() ||
        !c.value.trim()
      )
        continue;
      const key = norm(c.field);
      if (!fields.has(key)) fields.set(key, new Set());
      fields.get(key).add(norm(c.value));
    }
    return cards.map((c) => {
      const key = canonical(c.url) + "|" + norm(c.claim);
      const duplicate = seen.has(key);
      if (!c.excluded) seen.add(key);
      const conflict =
        c.kind === types[0] && fields.get(norm(c.field))?.size > 1;
      const exact = !!(
        canonical(c.url) &&
        c.quote.trim() &&
        c.text.includes(c.quote.trim())
      );
      let reason = c.excluded
        ? "已排除"
        : !c.claim.trim()
          ? "空主张"
          : duplicate
            ? "重复来源"
            : conflict
              ? "资料冲突"
              : c.kind === types[1]
                ? "分析推断"
                : c.kind !== types[0]
                  ? "待验证"
                  : !exact
                    ? "缺有效引文"
                    : c.approved
                      ? "公开事实"
                      : "待人工复核";
      return {
        reason,
        exact,
        conflict,
        group: ["已排除", "重复来源"].includes(reason)
          ? "排除"
          : reason === "公开事实" || reason === "分析推断"
            ? reason
            : "待验证",
      };
    });
  }
  function search(s, q) {
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    return s.cards
      .map((c, i) => {
        let text = [c.title, c.url, c.text, c.field, c.claim]
          .join(" ")
          .toLowerCase();
        return { i, score: tokens.filter((k) => text.includes(k)).length };
      })
      .filter((r) => !tokens.length || r.score)
      .sort((a, b) => b.score - a.score);
  }
  function report(s) {
    const clean = (x) => String(x || "").replace(/[\r\n<>]/g, " ");
    const info = audit(s.cards);
    let lines = [
      "# " + s.mode + " · " + clean(s.topic),
      "范围 / " + clean(s.scene),
      "资料模式 / " +
        clean(s.engine) +
        " · 快照时间 " +
        clean(s.fetched) +
        " · 复核人 " +
        clean(s.reviewer || "待填") +
        " · 人工计时 " +
        s.seconds +
        " 秒",
    ];
    if (s.mode === "竞品比较") {
      const safe = (v) => clean(v).replaceAll("|", "｜");
      const matrix = s.cards.flatMap((c, i) =>
        info[i].group === "排除" || !c.field
          ? []
          : [
              "|" +
                [c.field, c.value || "未核实", "S" + (i + 1), info[i].reason]
                  .map(safe)
                  .join("|") +
                "|",
            ],
      );
      lines.push(
        "## 比较清单（含未核项）",
        [
          "|主体与指标|取值|来源|核验状态|",
          "|---|---|---|---|",
          ...matrix,
        ].join("\n"),
      );
    }
    for (const group of ["公开事实", "分析推断", "待验证"]) {
      lines.push("## " + group);
      const bucket = [];
      s.cards.forEach((c, i) => {
        const a = info[i];
        if (a.group !== group) return;
        let str =
          "- [S" + (i + 1) + "] " + clean(c.claim) + "（" + a.reason + "）";
        if (a.exact) str += "\n  - 原文「" + clean(c.quote) + "」";
        if (canonical(c.url))
          str +=
            "\n  - " +
            clean(c.title) +
            " · " +
            clean(c.date || "时间未知") +
            " · " +
            canonical(c.url);
        if (c.note) str += "\n  - 审核说明 " + clean(c.note);
        bucket.push(str);
      });
      lines.push(bucket.join("\n") || "暂无可列条目。");
    }
    lines.push(
      "## 实施条件",
      s.conditions || "需确认授权范围、负责人和试点边界。",
      "## 访谈问题",
      s.questions || "请描述最近一次相关任务及其影响。",
    );
    lines.push(
      "## 核查记录",
      "排除或重复 " +
        info.filter((a) => a.group === "排除").length +
        " 条 · 无效检索记录 " +
        s.invalid.length +
        " 条 · 编辑 " +
        s.edits.length +
        " 次",
    );
    for (const [i, a] of info.entries())
      if (a.group === "排除")
        lines.push(
          "- S" + (i + 1) + " " + a.reason + " " + clean(s.cards[i].note),
        );
    return lines.join("\n\n");
  }
  return {
    create,
    types,
    samples,
    card,
    canonical,
    plans,
    audit,
    report,
    search,
  };
})();
if (typeof module !== "undefined") module.exports = Research;
