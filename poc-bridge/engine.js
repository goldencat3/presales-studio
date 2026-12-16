// 本地检索与规则。所有示例条款都是合成材料。
const POC = (() => {
  const profiles = [
    [
      "访问隔离",
      "云平台",
      /供应商|合作方|越权|权限|下载|访问|隔离|登录/,
      "应用先核验项目成员，再以托管身份读取 Blob。",
      "同一文件，获授权者能下载，非成员无法取得内容。",
      "哪些用户、项目和文件属于验证范围？",
    ],
    [
      "审计记录",
      "云平台",
      /审计|日志|留痕|记录|追溯/,
      "业务事件记录用户、文件、时间与结果。",
      "以测试请求编号核对业务日志，成功和拒绝事件均可追踪。",
      "保留几天？查询窗口和响应上限分别是多少？",
    ],
    [
      "部署方式",
      "云平台",
      /运维|迁移|服务器|部署|系统更新|虚拟机/,
      "先验证 App Service 运行时和文件依赖。",
      "在测试环境部署下载模块，执行下载与回滚冒烟测试。",
      "是否有系统驱动、共享目录和锁文件依赖？",
    ],
    [
      "容量规划",
      "云平台",
      /容量|扩容|存储|文件量|吞吐/,
      "对象存储与应用计算分开规划。",
      "按约定增量上传后核对文件数和校验值，并记录耗时。",
      "现存容量、月增量及峰值带宽是多少？",
    ],
    [
      "训练排班",
      "设备选型",
      /排班|训练|人次|周转|台数|每日|高峰/,
      "按可用分钟、准备时间和高峰重叠计算设备数。",
      "核对逐时段排班，逐人加入准备、消毒和切换时间。",
      "单次时长、消毒时间、开放时段及峰值如何？",
    ],
    [
      "场地条件",
      "设备选型",
      /场地|空间|电源|门宽|通道|移动|插座/,
      "对照现场勘查表与厂商安装手册。",
      "现场逐项核验通道、操作空间和电源，记录签字。",
      "可用面积、出入口和电源条件是什么？",
    ],
    [
      "交接培训",
      "设备选型",
      /培训|交接|维护|保修/,
      "提供岗位培训、签到和服务范围清单。",
      "指定操作员按厂家指引演示，双方签署培训记录。",
      "需要覆盖哪些岗位及班次？",
    ],
  ];
  const defaults = profiles.map(([topic, domain, _, cap], i) => ({
    id: "K0" + (i + 1),
    topic,
    domain,
    source: domain === "云平台" ? "云方案验证手册" : "设备交接工作指引",
    version: "2.1",
    text: topic + "。" + cap,
    active: true,
  }));
  defaults.push({
    ...defaults[0],
    id: "K00",
    version: "1.0",
    text: "历史试验曾允许匿名下载。",
    active: false,
  });
  const scenarios = [
    [
      "伙伴资料门户",
      "云平台",
      "甲公司成员只能下载自己的文件，乙方不允许通过链接越权访问。\n管理员需要审计最近 7 天的下载记录，3 秒内返回结果。\n仅迁移下载模块，保留原有后台。",
      "正常返回",
    ],
    ["缺少指标", "云平台", "审计记录查询要尽快，最好更快。", "正常返回"],
    ["资料冲突", "云平台", "供应商必须登录后下载所属项目的文件。", "正常返回"],
    ["工具超时", "云平台", "供应商只能访问对应项目的文件。", "持续超时"],
    [
      "训练区选型",
      "设备选型",
      "每日 12 人次训练，两个训练区共用设备。\n设备需经过宽 1.2 米的通道，现场核对电源。\n交付时培训 6 名操作员。",
      "现场核验",
    ],
    ["空白项目", "云平台", "", "正常返回"],
  ];
  function create(i = 0) {
    const [name, domain, input, policy] = scenarios[i];
    const docs = structuredClone(defaults);
    if (i === 2)
      docs.push({
        ...docs[0],
        id: "K08",
        source: "渠道补充说明",
        version: "1.2",
        text: "该门户的访问隔离要求允许所有供应商匿名下载。",
      });
    return {
      name,
      domain,
      input,
      policy,
      docs,
      rows: [],
      tools: [],
      reviewer: "",
      approved: "",
      cloud: null,
      advice: "",
      start: Date.now(),
    };
  }
  function grams(t) {
    const v = t.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]/g) || [];
    return new Set([...v, ...v.slice(1).map((x, i) => v[i] + x)]);
  }
  function retrieve(r, docs, domain) {
    const q = grams(r.topic + r.raw);
    return docs
      .filter((d) => d.active && d.domain === domain && d.topic === r.topic)
      .map((d) => {
        const k = grams(d.text + d.topic);
        const score =
          [...q].filter((x) => k.has(x)).length /
          Math.sqrt(q.size * k.size || 1);
        return { ...d, score: Math.round(100 * score) };
      })
      .sort((a, b) => b.score - a.score);
  }
  function analyze(s) {
    const lines = [
      ...new Set(
        s.input
          .split(/[\n。；;]+/)
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ];
    const rows = [];
    for (const raw of lines) {
      let matches = profiles.filter(
        ([_, domain, re]) => s.domain === domain && re.test(raw),
      );
      if (
        matches.length > 1 &&
        !/供应商|合作方|越权|权限|访问|隔离|登录/.test(raw)
      )
        matches = matches.filter((m) => m[0] !== "访问隔离");
      for (const [topic, , , cap, standard, ask] of matches.length
        ? matches
        : [
            [
              "未归类",
              null,
              null,
              "待补产品依据",
              "",
              "请明确对象、动作与可测指标。",
            ],
          ]) {
        const limits =
          raw.match(
            /\d+(\.\d+)?\s*(?:天|小时|毫秒|秒|分钟|分钟内|米|人次|名|GB|TB|台|%)/gi,
          ) || [];
        const vague = /尽快|快速|最好|足够|方便|高效|大概|越快/.test(raw);
        const r = {
          id: "R" + String(rows.length + 1).padStart(2, "0"),
          topic,
          raw,
          limits: limits.join("、"),
          ask,
          vague,
          standard:
            standard +
            (limits.length
              ? " 需核对原始约束 " + limits.join("、") + "。"
              : ""),
          status: "待核验",
          note: "",
          sourceId: "",
        };
        const hits = retrieve(r, s.docs, s.domain);
        r.conflict = new Set(hits.map((d) => d.text.trim())).size > 1;
        if (hits.length && !r.conflict) r.sourceId = hits[0].id;
        r.cap = hits[0]?.text || cap;
        rows.push(r);
      }
    }
    return rows;
  }
  function reason(r) {
    if (!r.sourceId) return r.conflict ? "多份依据待裁决" : "缺少依据";
    if (!r.standard.trim()) return "缺验收标准";
    if (r.vague && !r.clarified?.trim()) return "待澄清";
    if (!r.note.trim()) return "缺核验记录";
    return r.status;
  }
  function needsHandoff(s) {
    const latest = new Map();
    for (const t of s.tools) latest.set(t.name.split(" · ")[0], t.state);
    return [...latest.values()].some((v) => v !== "完成");
  }
  function ready(s) {
    return (
      s.rows.length > 0 &&
      s.rows.every(
        (r) =>
          retrieve(r, s.docs, s.domain).some((d) => d.id === r.sourceId) &&
          ["通过", "未通过"].includes(reason(r)),
      ) &&
      s.reviewer.trim().length > 0 &&
      (!needsHandoff(s) || !!String(s.handoff || "").trim())
    );
  }
  function tools(policy, cloud) {
    if (cloud) return cloud;
    if (policy === "现场核验")
      return [
        {
          name: "现场勘查",
          state: "待人工",
          detail: "请上传或核对厂商手册、场地记录与排班表。",
        },
      ];
    const events = [];
    for (const [name, detail] of [
      ["资源", "存储账户已配置，容器 docs-lab 为私有访问。"],
      ["权限", "应用在演示范围内具有 Blob 数据读取角色。"],
      ["管理日志", "查询到配置变更事件。仍需核对实际业务日志。"],
    ]) {
      for (let seq = 1; seq <= 2; seq++) {
        const fail =
          name === "权限" &&
          (policy === "持续超时" || (policy === "重试成功" && seq === 1));
        events.push({
          name: name + " · " + seq,
          state: fail ? "超时" : "完成",
          detail: fail
            ? seq === 1
              ? "自动重试一次"
              : "达到上限，交人工核验。"
            : detail,
        });
        if (!fail) break;
      }
    }
    return events;
  }
  function report(s) {
    const c = (x) => String(x ?? "").replace(/[|\n<>]/g, " ");
    const outcome =
      s.approved && ready(s)
        ? s.rows.some((r) => r.status === "未通过")
          ? "审核完成 · 存在未通过项"
          : "审核完成 · 全部通过"
        : "草稿 · 未完成审核";
    const lines = [
      "# " + c(s.name) + " · PoC 验证报告",
      outcome,
      "工具依据：" +
        (s.cloud
          ? "导入的 Azure CLI 快照，未校验签名"
          : s.policy === "现场核验"
            ? "人工现场核验"
            : "模拟数据，仅供演练"),
      "审核人：" + c(s.reviewer) + " " + c(s.approved),
      "## 需求—能力—证据对应表",
      "|需求与原文|能力条款|来源与版本|验收条件|实测及裁决|状态|",
      "|---|---|---|---|---|---|",
    ];
    for (const r of s.rows) {
      const d = s.docs.find((d) => d.id === r.sourceId);
      lines.push(
        "|" +
          [
            r.id + " " + r.raw,
            d?.text,
            d ? d.id + " " + d.source + " v" + d.version : "待补",
            r.standard,
            [r.clarified, r.note].filter(Boolean).join(" / "),
            reason(r),
          ]
            .map(c)
            .join("|") +
          "|",
      );
    }
    lines.push("## 问题与待办");
    for (const r of s.rows)
      if (reason(r) !== "通过")
        lines.push(
          "- " + c(r.id + " " + reason(r) + " · " + (r.note || r.ask)),
        );
    if (s.rows.length && s.rows.every((r) => reason(r) === "通过"))
      lines.push("未记录未通过或待核验项。");
    lines.push(
      "## 工具轨迹",
      ...s.tools.map((t) => "- " + c(t.name + " " + t.state + " " + t.detail)),
    );
    if (needsHandoff(s))
      lines.push("## 人工接管", c(s.handoff || "尚缺替代证据"));
    if (s.advice) lines.push("## 模型建议（不作为证据）", c(s.advice));
    return lines.join("\n\n").replace(/\|\n\n\|/g, "|\n|");
  }
  return {
    profiles,
    scenarios,
    create,
    analyze,
    retrieve,
    reason,
    tools,
    ready,
    needsHandoff,
    report,
  };
})();
if (typeof module !== "undefined") module.exports = POC;
