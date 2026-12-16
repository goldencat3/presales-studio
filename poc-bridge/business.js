// 每条需求有独立的验收版本、执行历史和问题状态。
const Bridge = (() => {
  const nav = [
    ["home", "项目概览", "layout-dashboard"],
    ["req", "验收标准", "clipboard-list"],
    ["execute", "执行与复测", "list-todo"],
    ["lab", "响应速度测试", "activity"],
    ["rank", "搜索结果测试", "scan-search"],
    ["kb", "技术资料", "library"],
    ["report", "PoC 验证报告", "file-check-2"],
  ];
  const testName = (r) => ({ 性能: "响应速度", 检索: "搜索结果", 功能: "功能" })[r.type] + "测试";
  const testButton = (r) => r.type === "性能" ? "导入请求明细" :
    r.type === "检索" ? "导入搜索结果" : r.runs.length ? "登记复测结果" : "登记实测结果";
  const blank = (v) => ({
    id: uid(),
    ...(v.demo ? {} : { noExternal: true }),
    ...v,
    rows: [],
    docs: [],
    tools: [],
    sign: null,
    advice: [],
    log: [],
  });
  const planItem = (p, r) => p.solution?.items.find(item => item.qid === r.qid);
  const solutionLabel = (p) => p.solution.name + " · 方案 v" + p.solution.version +
    (p.supersededBy ? "（历史版本，已有 v" + p.supersededBy + "）" : "");
  function solutionIntro(p, partial = false) {
    if (!p.solution) return "";
    const {components, summary} = p.solution;
    return panel(solutionLabel(p), '<div class="pad stack">' +
      (partial ? "<small>仅展示所选需求的实施方式，完整方案请查看项目概览。</small>" :
        "<b>" + h(components.join("、")) + "</b>" + (summary ? "<p>" + h(summary) + "</p>" : "")) +
      (p.supersededBy ? note("历史验证结果只适用于本版，请在项目列表切换到新版继续验证。", "amber") : "") +
      "</div>");
  }
  function implementation(p, r) {
    const item = planItem(p, r);
    if (!item) return "";
    return "<div><b>实施方式</b><p>" + h(item.approach) + "</p>" +
      (item.risks ? "<small>需核对　" + h(item.risks) + "</small>" : "") + "</div>";
  }
  const planColumns = (p, r) => {
    if (!p.solution) return [];
    if (!r) return ["方案", "方案版本", "实施方式"];
    const item = planItem(p, r);
    return [p.solution.name, p.solution.version, item?.approach || "本地补充"];
  };
  // 执行范围仅在当前会话内生效。用项目与需求编号关联，以便登记结果后保留本轮选择。
  const rounds = new Map();
  function roundRows(p) {
    const keys = rounds.get(p.id);
    if (!keys) return p.rows;
    const rows = p.rows.filter(r => keys.has(r.key));
    if (!rows.length) throw Error("本轮需求已移除，请重新载入项目。");
    return rows;
  }
  function selectRound(p, rows) {
    if (!rows.length || rows.some(r => !p.rows.includes(r)) || new Set(rows).size !== rows.length)
      throw Error("请至少选择一项本项目的需求。");
    if (rows.length === p.rows.length) rounds.delete(p.id);
    else rounds.set(p.id, new Set(rows.map(r => r.key)));
  }
  const newRow = (v, p) => ({
    key: "R" + String(p.rows.length + 1).padStart(2, "0"),
    title: "",
    raw: "",
    source: "",
    standard: "",
    priority: "必须",
    owner: p.owner,
    due: day(7),
    confirmed: "",
    topic: "未归类",
    type: "功能",
    ver: 1,
    runs: [],
    ...v,
  });
  const execution = (r) => r.runs.findLast((t) => t.ver === r.ver);
  function applicability(r, t) {
    if (t.ver !== r.ver) return "旧版 · 不计入当前验收";
    if (execution(r) !== t) return "已被复测替代";
    return status(r) === "待澄清" ? "待澄清 · 暂不采信" : "当前结论";
  }
  // 只识别带明确比较符和单位的单一门槛，不能从任意段落自动推导验收规则。
  function gateConflict(r) {
    const text = r.standard || "";
    if (r.type === "检索") {
      const positions = Array.from(text.matchAll(/Hit@\s*(\d+)|前\s*(\d+|[一二三四五六七八九十])\s*(?:条|位)?\s*(?:的比例|命中率)/gi));
      if (positions.length === 1) {
        const token = positions[0][1] || positions[0][2];
        const k = /^\d+$/.test(token) ? Number(token) : "一二三四五六七八九十".indexOf(token) + 1;
        if (k !== r.rankGate.k)
          return "书面要求检查前 " + k + " 条，表单设置为前 " + r.rankGate.k +
            " 条。请统一检查条数。";
      }
    }
    const tests = r.type === "性能" ? [
      [/P95\s*(?:≤|<=|不超过)\s*(\d+(?:\.\d+)?)\s*(毫秒|ms|秒|s)/gi, r.gate.p95Ms, "P95 上限"],
      [/错误率\s*(?:≤|<=|不超过)\s*(\d+(?:\.\d+)?)\s*[%％]/g, r.gate.maxErrorPct, "错误率上限"],
    ] : r.type === "检索" ? [
      [/(?:命中率|进入前[一二三四五六七八九十0-9]+的比例|Hit@\s*\d+)\s*(?:≥|>=|至少|不低于)\s*(\d+(?:\.\d+)?)\s*[%％]/gi, r.rankGate.minHitPct, "最低命中率"],
    ] : [];
    for (const [pattern, expected, label] of tests) {
      const matches = Array.from(text.matchAll(pattern));
      if (matches.length !== 1) continue;
      const [, number, unit] = matches[0];
      const actual = Number(number) * (/^(秒|s)$/i.test(unit) ? 1000 : 1);
      if (Math.abs(actual - expected) > 1e-8)
        return label + "与书面条件不一致，请核对数字门槛和验收文字。";
    }
    return "";
  }
  const status = (r) =>
    !r.confirmed || !r.standard || gateConflict(r) ? "待澄清" : execution(r)?.status || "待验证";
  const stateTag = (r) =>
    chip(
      status(r),
      { 通过: "green", 未通过: "red", 待澄清: "amber", 待验证: "gray" }[
        status(r)
      ] || "amber",
    );
  const blocked = (r) => status(r) !== "通过" && r.priority === "必须";
  function decision(p) {
    const pending = p.rows.filter(blocked),
      passed = p.rows.filter((r) => status(r) === "通过").length,
      open = p.rows.filter((r) => status(r) !== "通过");
    const headline = !p.rows.length
      ? "还没有验收范围"
      : pending.length
        ? "暂缓交付"
        : open.length
          ? "需确认剩余风险"
          : "达到验收条件";
    return { pending, passed, open, headline };
  }
  function remaining(d) {
    const must = d.pending.length, other = d.open.length - must;
    const items = [must && must + " 项必须条件未满足", other && other + " 项建议条件待处理"].filter(Boolean);
    return items.length ? "还有 " + items.join("，") + "。" : "";
  }
  const basis = (r, p) => {
    const d = p.docs.find((d) => d.id === r.basis);
    return d ? d.source + " v" + d.version + " · " + d.text : "—";
  };
  const record = (r, values) => {
    if (!r.confirmed || !r.standard) throw Error("请先确认需求和验收条件");
    const conflict = gateConflict(r);
    if (conflict) throw Error(conflict);
    r.runs.push({
      ver: r.ver,
      basis: r.basis,
      standard: r.standard,
      method: r.method || "",
      raw: r.raw,
      confirmed: r.confirmed,
      title: r.title,
      at: now(),
      operator: who(),
      interviewRevision: r.interviewRevision,
      ...values,
    });
    r.plan = "";
  };
  const gate = {
    label: "审计查询",
    p95Ms: 3000,
    maxErrorPct: 1,
    minSamples: 100,
  };
  function seed() {
    const p = blank({
      name: "伙伴资料门户迁移",
      client: "岚桥制造",
      owner: "沈言",
      demo: true,
    });
    p.docs = POC.create().docs;
    [
      [
        "审计查询响应时间",
        "高峰时查上周的下载记录，至少 95% 的请求应在 3 秒内返回。",
        "审计查询 · 50 并发，P95 ≤ 3000 ms，错误率 ≤ 1%，至少 100 条。",
        "杨帆",
        "必须",
        "未通过",
        "审计记录",
      ],
      [
        "供应商之间的资料隔离",
        "乙公司即使拿到链接，也不能下载甲公司的文件。",
        "同一文件 D01，甲方有权账号成功，乙方被拒绝且响应无文件内容。",
        "沈言",
        "必须",
        "通过",
        "访问隔离",
      ],
      [
        "下载记录的完整性",
        "要查最近七天的数据，不能漏掉操作人。",
        "对账 38 条请求，检查边界内外记录，结果包含用户、文件、时间和状态。",
        "周宁",
        "必须",
        "未通过",
        "审计记录",
      ],
      [
        "发布模块保持原状",
        "迁移只涉及下载，发布仍走旧共享目录。",
        "上传 D02 后可经新门户下载，源文件校验值一致，发布端无改动。",
        "沈言",
        "必须",
        "通过",
        "部署方式",
      ],
      [
        "对象存储扩容演练",
        "为下季度新增的文件预留容量。",
        "在获授权的沙箱中追加 1 GB 样本，核对文件数和哈希。",
        "杨帆",
        "建议",
        "通过",
        "容量规划",
      ],
      [
        "离场后的权限回收",
        "希望供应商退出项目后尽快收回权限。",
        "待客户确认从合同结束还是管理员操作起算，是否包含已有会话。",
        "陈安",
        "建议",
        "待澄清",
        "访问隔离",
      ],
      [
        "迁移回滚",
        "出现问题需要切回旧服务。",
        "演练切换，15 分钟内恢复旧下载入口，抽查三份文件完整性。",
        "沈言",
        "必须",
        "通过",
        "部署方式",
      ],
      [
        "拒绝记录可追溯",
        "管理员也需要看到被拒绝的下载请求。",
        "拒绝事件能通过请求编号定位到操作人、资源、时间与原因。",
        "周宁",
        "建议",
        "待验证",
        "审计记录",
      ],
    ].forEach(([title, raw, standard, owner, priority, state, topic], i) => {
      const r = newRow(
        {
          title,
          raw,
          standard,
          owner,
          priority,
          topic,
          basis: p.docs.find((d) => d.topic === topic && d.active)?.id,
          source: "演练 · 需求评审纪要 第 1." + (i + 1),
          confirmed: state === "待澄清" ? "" : "业务负责人 · 范主管（演练）",
          due: day(i === 0 ? -1 : i + 1),
          type: i ? "功能" : "性能",
        },
        p,
      );
      if (!i) r.gate = { ...gate };
      if (["通过", "未通过"].includes(state)) {
        let result = i ? null : Metrics.evaluate(Metrics.sample(1), gate);
        record(r, {
          operator: owner,
          status: state,
          result,
          env: "UAT · 1.0",
          evidence: i ? "合成用例 T0" + (i + 1) : "演练 · round-1.csv",
          observed: [
            "P95 超标，4 次请求失败",
            "授权成功，跨项目拒绝",
            "38 条中缺少一条临界时刻记录",
            "D02 校验值一致",
            "全部哈希一致",
            "",
            "耗时 11 分钟，三份文件一致",
          ][i],
        });
      }
      if (i === 0) r.plan = "核查慢请求，按相同并发与数据量复测";
      if (i === 2) r.plan = "首测 38 条中漏记 1 条。修复时间边界问题后，用同一批请求逐条对账。";
      p.rows.push(r);
    });
    return [p];
  }
  function validate(p) {
    if (
      !Array.isArray(p.rows) ||
      !Array.isArray(p.docs) ||
      !Array.isArray(p.tools) ||
      !p.rows.every((r) => Array.isArray(r.runs) && r.key && r.title)
    )
      throw Error("无效验证项目");
    if (new Set(p.rows.map(r => r.key)).size !== p.rows.length) throw Error("需求编号重复");
    if (p.solution !== undefined) {
      if (typeof p.transfer !== "string" || !p.transfer ||
          p.rows.some(r => r.qid && (typeof r.qid !== "string" || !r.imported?.confirmed)))
        throw Error("方案缺少交接来源或确认记录");
      Handoff.solutionSnapshot(p.solution, p.rows);
      if (p.supersededBy !== undefined && (!Handoff.validRevision(p.supersededBy) || p.supersededBy <= p.solution.version))
        throw Error("方案版本无效");
    }
    const qids = new Set();
    for (const r of p.rows) {
      if (r.qid && qids.has(r.qid)) throw Error("交接单访谈编号重复");
      if (r.qid) qids.add(r.qid);
      if (r.interviewRevision !== undefined && !Handoff.validRevision(r.interviewRevision))
        throw Error("访谈修订号无效");
      if (
        !Number.isSafeInteger(r.ver) || r.ver < 1 ||
        !["功能", "检索", "性能"].includes(r.type)
      )
        throw Error("需求版本或类型不正确");
      if (
        (r.method !== undefined && typeof r.method !== "string") ||
        !["owner", "raw", "source", "confirmed", "due", "standard"].every(
          (k) => typeof r[k] === "string",
        )
      )
        throw Error("无效验收记录");
      if ((r.type === "检索" && !r.rankGate) || (r.type === "性能" && !r.gate))
        throw Error("缺少验收门槛");
      for (const t of r.runs) {
        if (!Number.isSafeInteger(t.ver) || t.ver < 1 || t.ver > r.ver)
          throw Error("历史轮次版本不正确");
        const data = t.ranking || t.result;
        if (
          t.ver === r.ver &&
          ((r.type === "检索" && !t.ranking) ||
            (r.type === "性能" && !t.result))
        )
          throw Error("缺少执行指标");
        if (data) {
          const l = data.limits;
          const expected = t.ranking ? r.rankGate : r.gate;
          if (
            data.status !== t.status ||
            !l ||
            !Array.isArray(data.issues) ||
            !Array.isArray(data.warnings)
          )
            throw Error("指标与结论不一致");
          if (
            t.ver === r.ver &&
            Object.keys(expected).some((k) => l[k] !== expected[k])
          )
            throw Error("计算门槛不一致");
          if (
            t.status === "通过" &&
            (!data.pass ||
              data.invalid ||
              data.n < l.minSamples ||
              data.issues.length ||
              (t.ranking
                ? data.leaks || !data.negatives || data.hitPct < l.minHitPct
                : data.p95 > l.p95Ms || data.errorPct > l.maxErrorPct))
          )
            throw Error("通过结论与样本指标冲突");
        }
        if (t.ranking) {
          const m = t.ranking;
          if (
            ![m.limits.k, m.n, m.hits, m.leaks, m.misses, m.invalid].every(
              Number.isFinite,
            )
          )
            throw Error("检索记录无效");
        }
        if (t.result) {
          const m = t.result;
          if (
            ![m.n, m.failed, m.p50, m.p95, m.p99].every(
              (n) => n === null || Number.isFinite(n),
            )
          )
            throw Error("压测记录无效");
        }
      }
      // 老版本曾允许交接覆盖已停用条款的待澄清状态。读取时保留证据并撤回错误确认。
      const inactive = r.basis && !p.docs.some((d) => d.id === r.basis && d.active);
      const issue = inactive ? "请更换或解除已停用的条款，并重新确认。" : gateConflict(r);
      if (r.confirmed && issue) {
        r.confirmed = "";
        r.reviewNote = issue;
        r.ver++;
        p.sign = null;
      }
    }
  }
  const displays = (r) =>
    (r.type !== "功能" && !r.confirmed ? "待核对 · " : "") + thresholdText(r);
  const thresholdText = (r) =>
    r.type === "检索"
      ? "前 " + r.rankGate.k + " 条命中率 ≥ " + r.rankGate.minHitPct +
        "% · 不得返回禁用文档 · 至少 " + r.rankGate.minSamples + " 题"
      : r.type === "性能" && r.gate
        ? "P95 ≤ " + r.gate.p95Ms + " ms · 错误率 ≤ " + r.gate.maxErrorPct +
          "% · 至少 " + r.gate.minSamples + " 条请求"
        : r.standard;
  // 当书面要求逐字包含全部数字时，客户版省略重复的一行。措辞或数值不同则同时保留。
  function extraThreshold(r) {
    if (r.type === "功能") return "";
    const limits = thresholdText(r);
    const compact = s => s.replace(/[\s，,。·]/g, "").replace(/条请求/g, "条");
    return compact(r.standard || "").includes(compact(limits)) ? "" : limits;
  }
  // 旧版工作簿逐字验证了导出时的说明文字，读取原有文件时仍按旧模板核对。
  const legacyThreshold = (r) =>
    r.type === "检索"
      ? "Top " +
        r.rankGate.k +
        " 命中率 ≥ " +
        r.rankGate.minHitPct +
        "% · 禁用文档 0 暴露 · n ≥ " + r.rankGate.minSamples
      : r.type === "性能" && r.gate
        ? "P95 ≤ " +
          r.gate.p95Ms +
          " ms · 错误率 ≤ " +
          r.gate.maxErrorPct +
          "% · n ≥ " +
          r.gate.minSamples
        : r.standard;
  const due = (r) => status(r) !== "通过" && r.due < day();
  const active = (p) =>
    p.rows
      .filter((r) => status(r) !== "通过")
      .sort(
        (a, b) =>
          Number(blocked(b)) - Number(blocked(a)) || a.due.localeCompare(b.due),
      );
  function standardsGrid(p, rows) {
    return table(
      [p.solution ? "需求 / 实施方式" : "需求 / 客户原话", "通过标准", "优先级", "客户确认", "验证状态", ""],
      rows.map((r) => {
        const i = p.rows.indexOf(r);
        return tr(
          "detail:" + i,
          `<div class="maincell"><b><span class="mono">${h(r.key)}</span>　${h(r.title)}</b><small>${h(cut(planItem(p, r)?.approach || r.raw, 55))}</small></div>`,
          `<div class="maincell">${h(r.standard || "待补充")}<small>${h(testName(r))} · v${h(r.ver)}</small></div>`,
          chip(r.priority, r.priority === "必须" ? "blue" : "gray"),
          status(r) === "待澄清" ? chip("待确认", "amber") : h(cut(r.confirmed, 22)),
          stateTag(r),
          btn(status(r) === "待澄清" ? "确认标准" : "编辑", "edit:" + i, "link", "pencil"),
        );
      }),
    );
  }

  function stats(p) {
    const { passed, pending, open } = decision(p);
    const mustCount = p.rows.filter(r => r.priority === "必须").length;
    const overdue = open.filter(due).length;
    return '<div class="stats">' +
      stat("客户要求", p.rows.length + " 项", mustCount + " 项必须达标", "clipboard-list") +
      stat("已通过", passed + " 项", (mustCount - pending.length) + " 项为必须项", "circle-check") +
      stat("仍需处理", open.length + " 项", overdue + " 项已逾期", "flag", overdue ? "hot" : "") +
      stat("测试记录", p.rows.reduce((n, r) => n + r.runs.length, 0) + " 次", "包含复测和旧版记录", "flask-conical") +
      "</div>";
  }
  function hero(p) {
    const { pending, passed, headline } = decision(p);
    const n = pct(passed, p.rows.length);
    const focus = active(p)[0];
    const title = headline + (pending.length ? " · " + pending.length + " 项必须条件未满足" : "");
    let hint = "先导入 Fieldbrief 交接单，或从会议纪要中提取客户要求。";
    let action = btn("手动添加要求", "edit:new", "", "plus");
    if (focus) {
      const i = p.rows.indexOf(focus);
      const clarify = status(focus) === "待澄清";
      const next = clarify ? focus.reviewNote || "请先和客户确认通过标准。" :
        focus.plan || (execution(focus)?.observed ? "上轮结果　" + execution(focus).observed : "按约定的标准完成测试。");
      hint = "下一步　" + focus.key + " " + focus.title + " · " + focus.owner + " 负责。" + next;
      action = btn(clarify ? "确认标准" : testButton(focus), (clarify ? "edit:" : "test:") + i, "", "arrow-right");
    } else if (p.rows.length) {
      hint = "已通过全部当前验收标准。请复核测试依据，再请客户确认。";
      action = btn("查看验证报告", "go:report", "", "arrow-right");
    }
    return `<div class="hero"><div class="ring" style="background:conic-gradient(#64e0b8 ${n}%,#ffffff26 0)"><div>${n}%<small>通过率</small></div></div><div class="grow">${row(chip("交付建议"), chip(p.demo ? "演练数据" : "客户项目"))}<h2>${h(title)}</h2><p>${h(hint)}</p></div>${action}</div>`;
  }
  function summary(t) {
    if (!t?.result) return "";
    const m = t.result;
    return `<div class="chart"><b>${h(m.label || "所有请求")} · ${m.n} 条</b>${["p50", "p95", "p99"].map((k) => `<small>${k.slice(1)}% 的请求在此时间内完成（${k.toUpperCase()}）　${m[k] ?? "—"} ms</small><div class="bar"><i style="width:${pct(m[k], m.p99 || 1)}%;background:${k === "p95" && m[k] > m.limits.p95Ms ? "#df7043" : "var(--hi)"}"></i></div>`).join("")}<small>失败 ${m.failed} 次 · 错误率 ${m.errorPct == null ? "—" : m.errorPct.toFixed(2) + "%"} · ${m.rps == null ? "无法计算每秒请求数" : m.rps.toFixed(1) + " 请求/秒"}</small>${m.delta ? `<b>相比上轮，P95 变化　${m.delta.p95} ms ｜ 错误率 ${m.delta.errorPct.toFixed(2)} 个百分点</b>` : ""}${[...m.issues, ...m.warnings, ...(m.invalidRows || []).map((x) => (typeof x === "string" ? x : JSON.stringify(x)))].map((t) => note(t, "amber")).join("")}</div>`;
  }
  function trail(r) {
    return (
      [...r.runs]
        .reverse()
        .map(
          (t, j) =>
            `<article>${row(chip("第 " + (r.runs.length - j) + " 轮 · v" + t.ver, "gray"), chip(t.status, applicability(r, t) !== "当前结论" ? "gray" : t.status === "通过" ? "green" : "red"), chip(applicability(r, t), t.ver !== r.ver ? "amber" : "gray"), h(t.operator))}<small>${h(fmt(t.at))} · ${h(t.env)} · ${h(t.evidence)}</small><blockquote>${h(t.observed)}</blockquote>${summary(t)}${t.ranking ? rankChart(t.ranking) : ""}<details><summary>当时的验收条件</summary>${h(t.raw)}<p>${h(t.standard)} · ${h(limitText(t))} · ${h(t.confirmed)}</p></details></article>`,
        )
        .join("") || empty("尚无执行记录")
    );
  }

  function measurementPanel(p, r) {
    const i = p.rows.indexOf(r);
    const needsConfirmation = status(r) === "待澄清";
    const buttons = needsConfirmation
      ? [btn("确认验收标准", "edit:" + i, "primary", "pencil")]
      : [btn(testButton(r), "test:" + i, "primary", "upload"), btn("修改标准", "edit:" + i)];
    if (p.demo && !needsConfirmation) {
      if (r.type === "检索") {
        buttons.push(btn("演练首测", "rankExample:" + i + ":1", "light", "play"),
          btn("演练复测", "rankExample:" + i + ":2", "light", "play"));
      } else {
        buttons.push(btn("演练复测", "sample:" + i + ":2", "light", "play"),
          btn("首测示例 CSV", "csv:1", "link"), btn("复测示例 CSV", "csv:2", "link"));
      }
    }
    return panel(r.key + " · " + r.title,
      `<div class="pad stack"><p>${h(displays(r))}</p>
        ${needsConfirmation ? note(r.reviewNote || "请先和客户确认标准，确认后再导入测试数据。", "amber") : ""}
        ${row(...buttons)}<div class="cards">${trail(r)}</div></div>`, stateTag(r));
  }

  function performancePanel(p) {
    const selected = p.rows.filter(r => r.type === "性能");
    return base("响应速度测试",
      "高峰期能否及时响应？导入测试工具的请求记录，核对响应时间、错误率和请求数。",
      row(btn("下载请求模板", "csv", "", "download"), btn("新增速度测试", "edit:new:perf", "primary", "plus"))) +
      panel("请求明细从哪里来？",
        '<div class="pad stack"><p>请测试同事用 JMeter 等工具模拟多人同时操作，导出请求明细。每行记录一次请求，包含接口名称、耗时和是否成功。这里读取测试结果，不会访问客户系统。</p>' +
        '<small>若约定 P95 ≤ 3 秒，至少 95% 的请求要在 3 秒内完成。若每次都必须达标，还要核对最大耗时。</small>' +
        '<details><summary>查看填写示例和导入格式</summary>' +
        table(["时间戳(ms)", "接口名称", "耗时(ms)", "是否成功"], [
          tr("", "1767225600000", "审计查询", "2290", "是"),
          tr("", "1767225600100", "审计查询", "4000", "否"),
        ]) +
        '<small>可导入 CSV、TSV、TXT 或 XLSX。保留失败和超时请求。填写起始时间戳后可计算每秒请求数，单位为毫秒。示例数字仅用于演练。</small></details></div>') +
      (selected.length ? selected.map(r => measurementPanel(p, r)).join("") :
        empty("请先新增速度测试，或在「验收标准」中点开需求，转为响应速度测试。"));
  }

  function rankPanel(p) {
    const selected = p.rows.filter(r => r.type === "检索");
    return base("搜索结果测试",
      "知识库能否搜到正确资料？有没有返回当前用户无权查看的文档？",
      row(btn("下载题库模板", "rankCsv", "", "download"), btn("新增搜索测试", "rankSetup", "primary", "plus"))) +
      panel("怎样算搜对了？",
        '<div class="pad stack"><p>假设客户要求看前 5 条。正确手册排第 3 条算命中，排第 6 条就不算。20 道题里有 18 道命中，命中率就是 90%。</p>' +
        '<small>权限要检查全部返回结果。禁用文档排在第 6 条也算越权。AI 回答是否正确、引用链接能否打开，需要另外验证。</small>' +
        '<details><summary>查看题库示例和填写方法</summary><p>用授权测试账号逐题搜索，每题填一行。将实际返回的文档编号按原顺序填入“实际召回”，多个编号用 | 分开，没有结果则留空。</p>' +
        table(["问题编号", "相关文档", "实际召回", "禁用文档"], [
          tr("", "Q01", "A1|A2", "B1|A2|A1", "C1"), tr("", "Q02", "D1", "—", "D3"),
        ]) + '<small>Q01 的 A2 排第 2。Q02 没有搜索结果，导入时留空。至少一道题需指定禁用文档。支持 CSV、TSV、TXT 或 XLSX。复测沿用同一题库、文档版本和测试账号。</small></details></div>') +
      (selected.length ? selected.map(r => measurementPanel(p, r)).join("") :
        panel("先准备一组客户会问的问题",
          `<div class="pad stack"><p>下载模板填写题库，再新增搜索测试。已有客户要求时，可在「验收标准」点开需求，转为搜索结果测试。</p>
          ${row(btn("用 20 道示例题试算", "inspect:1", "light", "play"), btn("首测示例 CSV", "rankCsv:1"), btn("复测示例 CSV", "rankCsv:2"))}</div>`));
  }

  function rankChart(m) {
    return `<div class="chart"><b>前 ${m.limits.k} 条命中率　${m.hitPct == null ? "—" : m.hitPct.toFixed(1) + "%"}　·　${m.hits} / ${m.n}</b><small>正确资料的排名得分（MRR）　${m.mrr?.toFixed(3) ?? "—"}，越接近 1，通常排得越靠前</small><div class="bar"><i style="width:${m.hitPct || 0}%"></i></div><p>越权 ${m.leaks} 题　漏检 ${m.misses} 题　无效 ${m.invalid} 行</p>${[...m.issues, ...m.warnings].map((t) => note(t, "amber")).join("")}${
      m.failures.length
        ? table(
            ["问题编号", "失败原因", "禁用文档"],
            m.failures
              .slice(0, 20)
              .map((f) =>
                tr("", h(f.id), h(f.reason), h(f.forbidden.join("、"))),
              ),
          )
        : ""
    }<small>最多预览 20 道失败题。完成登记后可在「PoC 验证报告」下载 Excel 查看详情。</small></div>`;
  }
  function rankTest(p, i, csv, name, result = {}) {
    const r = p.rows[i];
    if (!r.confirmed) return edit(p, i);
    const baseline = r.runs.find(
      (t) =>
        t.ver === r.ver &&
        t.ranking &&
        !t.ranking.invalid &&
        t.ranking.negatives > 0 &&
        t.ranking.n >= r.rankGate.minSamples,
    );
    const m = Ranking.evaluate(csv, r.rankGate, baseline?.ranking);
    modal(
      "核对搜索结果 · " + r.key,
      tagRank(m) +
        rankChart(m) +
        input("环境和题库版本", "env", result.env || (p.demo ? "合成 · 20 题 · v1" : "")) +
        input("证据位置", "evidence", result.evidence || name) +
        input(
          "观察结果与局限",
          "observed",
          "前 " +
            m.limits.k +
            " 条命中 " +
            m.hits +
            "/" +
            m.n +
            "，越权 " +
            m.leaks +
            " 题。" +
            m.issues.join(" "),
          "area",
        ),
      "登记本轮结果",
      (v) =>
        change(
          r.key + " 搜索结果测试" + m.status,
          (d) => {
            record(d.rows[i], { ...v, ranking: m, status: m.status });
            d.sign = null;
          },
          tab === "execute" ? tab : "rank",
        ),
    );
  }
  const tagRank = (m) => chip(m.status, m.pass ? "green" : "red");
  const rankInputs = (m) =>
    columns(
      input("检查前几条结果", "k", m.k, "number", 'min="1" max="100"'),
      input(
        "最低命中率 %",
        "minHitPct",
        m.minHitPct,
        "number",
        'min="0" max="100" step="any"',
      ),
      input("最少题数", "minSamples", m.minSamples, "number", 'min="1"'),
    ) + note("填 5 表示正确资料要出现在前 5 条。至少一道题要指定禁用文档，任何位置返回禁用文档都算越权。");

  function task(r, legacy = false) {
    const step = defaultTask(r, legacy);
    if (step.header && r.method) step.how = r.method + " " + step.how;
    return step;
  }
  function defaultTask(r, legacy) {
    const state = status(r);
    if (state === "待澄清")
      return {
        action: "先确认条件",
        how: r.reviewNote || "和客户核对适用范围、预期结果及验收标准，再填写确认记录。",
        evidence: "客户答复、确认人和会议记录",
      };
    if (state === "通过")
      return {
        action: "核对证据",
        how: "当前版本已通过，交付前复核测试范围与执行记录。",
        evidence: execution(r).evidence,
      };
    const action = state === "待核查" ? "补全数据" : r.runs.length ? "复测" : "首测";
    if (r.type === "性能")
      return {
        action,
        how: (legacy ? "在授权环境按约定负载发压。每次请求一行，接口范围为" :
          "请测试同事模拟约定的并发量，导出每次请求的明细。测试范围为") +
          (r.gate.label ? "「" + r.gate.label + "」" : "全部接口") +
          "，至少 " + r.gate.minSamples + " 条。保留失败和超时请求。",
        evidence: legacy ? "提供毫秒耗时、接口名称、是否成功（是或否）及原始压测记录。时间戳可选，单位为毫秒。" :
          "每次请求一行，填写接口名称、耗时（毫秒）和是否成功。起始时间戳可选，请保留原文件。",
        header: ["时间戳(ms)", "接口名称", "耗时(ms)", "是否成功"],
      };
    if (r.type === "检索")
      return {
        action,
        how: "用固定账号和资料快照逐题查询，至少 " + r.rankGate.minSamples +
          " 题。标注目标文档和禁止访问的文档，按实际顺序保留全部返回结果。",
        evidence: legacy ? "每题一行，多份文档 ID 用 | 分隔。无召回时留空，至少一题有禁用文档。另核查回答和引用。" :
          "每题一行，多份文档编号用 | 分隔。没有搜索结果时留空。至少一道题须指定禁用文档。另查回答和引用。",
        header: ["问题编号", "相关文档", legacy ? "实际召回" : "返回文档", "禁用文档"],
      };
    return {
      action,
      how: /隔离|越权|代理商/.test(r.topic + r.standard)
        ? "用两组授权测试账号分别操作，核对允许和拒绝的结果，并单独检查返回内容和引用。"
        : r.topic === "审计记录"
          ? "对照原始请求清单逐条查记录，检查起止时间边界和缺失字段，列出差异。"
          : "按验收条件在测试环境实际操作，逐项比对预期与观察结果，记录偏差。",
      evidence: "保留截图、日志或工单编号。汇总一行实际观察，核验结果填通过、未通过或待核查。",
      header: ["实际观察", "核验结果"],
    };
  }

  // 计划表覆盖整个范围。只有已确认且仍待执行的条目生成空白回填表。
  function resultSheet(p, r, legacy = false) {
    const step = task(r, legacy);
    if (!step.header) throw Error("请从待执行的已确认用例导出回填表");
    return {
      name: r.key + "-" + r.type,
      rows: [
        ["PoC 回填 v1", r.key, "v" + r.ver, "第 " + (r.runs.length + 1) + " 轮"],
        ["项目编号", p.id, r.type, r.title],
        ["验收条件", r.standard, legacy ? "计算门槛" : "判定标准",
          r.type === "功能" ? "人工核对" : legacy ? legacyThreshold(r) : displays(r)],
        ["执行步骤", step.how, "如何填写", step.evidence],
        ["填写位置", "在 B6 填写测试环境和版本，在 D6 填写证据位置。第 8 行开始填写明细。", "项目", p.client + " · " + p.name + (p.demo ? "（合成演练）" : "")],
        ["环境与版本", "", "证据位置或工单", ""],
        step.header,
      ],
    };
  }

  function executionBook(p, rows = roundRows(p)) {
    if (!rows.length) throw Error("请先建立验收范围");
    const forms = [];
    const plan = {
      name: "执行计划",
      rows: [
        ["编号", "验收版本", "优先级", "任务", "状态", "负责人", "期限", "下一步", "验收条件", "执行步骤", "需留证据", "跟进安排", "回填表", "项目", "资料属性", ...planColumns(p)],
        ...rows.map((r) => {
          const step = task(r);
          const form = step.header && resultSheet(p, r);
          if (form) forms.push(form);
          return [
            r.key, r.ver, r.priority, r.title, status(r), r.owner, r.due,
            step.action, r.standard, step.how, step.evidence, r.plan || "",
            form?.name || "—", p.client + " · " + p.name, p.demo ? "合成演练" : "项目工作底稿",
            ...planColumns(p, r),
          ];
        }),
      ],
    };
    if (forms.length > 63)
      throw Error("待执行项超过 63 项，请用各条目的“单项模板”分开导出。");
    return [plan, ...forms];
  }

  // OfficeIO 将可见工作表以空行分隔。逐项导入并校验快照，原始明细不写入工作区。
  function readResult(p, r, text) {
    const current = resultSheet(p, r).rows;
    const sheets = text.split("\n\n").filter((s) => s.startsWith("PoC 回填 v1\t" + r.key + "\t"));
    if (sheets.length !== 1) throw Error("请使用「执行与复测」导出的工作簿，保留一张 " + r.key + " 回填表");
    const rows = sheets[0].split("\n").map((line) => line.split("\t"));
    // V2.2 的回填表使用旧列名。只接受完整旧模板，仍核验项目、版本、轮次和每个字段。
    const template = rows[2]?.[2] === "计算门槛" ? resultSheet(p, r, true).rows : current;
    const norm = (s) => String(s ?? "").replace(/[\r\n\t]+/g, " ").trim();
    for (let i = 0; i < template.length; i++) {
      if (!rows[i] || template[i].some((v, j) =>
        v && norm(v) !== norm(rows[i][j])))
        throw Error("回填表的项目、条件、轮次或表头已变化，请重新导出 " + r.key + " 的模板");
    }
    const env = rows[5][1]?.trim(), evidence = rows[5][3]?.trim();
    if (!env || !evidence) throw Error("请补充 B6 的环境与版本和 D6 的证据位置");
    const data = rows.slice(7), header = template[6];
    if (!data.length) throw Error("请从第 8 行开始填写实测结果");
    if (data.some((cells) => cells.slice(header.length).some((x) => x.trim())))
      throw Error("回填明细超出模板列数，请检查表头与内容");
    if (r.type === "功能") {
      const observed = data[0][0]?.trim(), state = data[0][1]?.trim();
      if (data.length !== 1 || !observed || !["通过", "未通过", "待核查"].includes(state))
        throw Error("功能回填只需一行实际观察和核验结果（通过、未通过或待核查）");
      return { env, evidence, observed, status: state };
    }
    // Excel 省略行末空格子时补齐列，按现有评测器的 CSV 规则转义。
    const csv = [header, ...data].map((cells) =>
      header.map((_, col) => '"' + (cells[col] || "").replace(/"/g, '""') + '"').join(","),
    ).join("\n");
    return { env, evidence, csv };
  }

  function taskCard(p, r) {
    const i = p.rows.indexOf(r), step = task(r), last = execution(r);
    const actions = step.header ? [
      btn(testButton(r), "test:" + i, "primary", r.type === "功能" ? "pencil" : "upload"),
      btn("导入回填表", "loadResult:" + i, "", "upload"),
      btn("单项模板", "executionBook:" + i, "link", "download"),
    ] : [btn("和客户确认标准", "edit:" + i, "primary", "pencil")];
    if (p.demo && step.header && r.type !== "功能") {
      const round = last ? 2 : 1;
      actions.push(btn(round === 1 ? "演练首测" : "演练复测",
        (r.type === "检索" ? "rankExample:" : "sample:") + i + ":" + round, "light", "play"));
    }
    return panel(r.key + " · " + r.title,
      `<div class="pad stack">
        ${row(chip(r.priority, blocked(r) ? "red" : "gray"), chip(testName(r), "blue"), h(r.owner), chip("截止 " + r.due, due(r) ? "red" : "gray"))}
        ${implementation(p, r)}
        <div><b>通过标准</b><p>${h(r.standard || r.raw)}</p>${r.type === "功能" ? "" : "<small>" + h(displays(r)) + "</small>"}</div>
        ${last?.observed ? note("上轮结果　" + last.observed, "amber") : ""}
        ${r.plan ? "<p><b>下一步　</b>" + h(r.plan) + "</p>" : ""}
        <div><b>${step.header ? "怎样验证" : "还需确认"}</b><p>${h(step.how)}</p><small>${h(step.evidence)}</small></div>
        ${row(...actions)}
        ${row(btn("分派与排期", "plan:" + i, "link", "calendar"), btn("查看执行历史", "detail:" + i, "link", "history"))}
      </div>`, stateTag(r));
  }

  function passedGrid(p, rows) {
    return table(["已通过的需求", "最近一次验证", "实测结果", "证据位置", ""],
      rows.filter(r => status(r) === "通过").map((r) => {
        const run = execution(r), i = p.rows.indexOf(r);
        return tr("detail:" + i,
          "<b>" + h(r.key + "　" + r.title) + "</b><small>" + h(testName(r)) + "</small>",
          h("第 " + r.runs.length + " 轮 · v" + r.ver) + "<small>" + h(fmt(run.at)) + "</small>",
          h(cut(run.observed, 60)), h(cut(run.evidence, 36)),
          btn("查看记录", "detail:" + i, "link", "chevron-right"));
      }));
  }

  function executePanel(p) {
    const rows = roundRows(p), partial = rows.length < p.rows.length;
    const { pending, passed } = decision({rows});
    const head = base(
      "执行与复测",
      p.name + " · 本轮 " + rows.length + " / " + p.rows.length + " 项，" + pending.length + " 项必须条件待解决，" + passed + " 项已通过。",
      row(
        ...(p.rows.length ? [btn("选择本轮需求", "report:round", "light", "clipboard-list"),
          btn("导出计划与回填表", "executionBook", "primary", "sheet")] : []),
        btn("查看验证报告", "go:report", "", "arrow-right"),
      ),
    ) + solutionIntro(p, partial);
    if (!p.rows.length)
      return head + panel("先确定本次要验证什么",
        `<div class="pad stack"><p>列出客户要求，和客户确认通过标准，安排负责人和期限。</p>${btn("制定验收标准", "go:req", "primary", "arrow-right")}</div>`);
    // 每条需求只存在一个当前状态。切换筛选仅改变视图，不另存一份问题清单。
    const queue = active({rows});
    const stages = [
      ["待办", "全部待办", queue.length],
      ...[["待澄清", "待澄清"], ["待验证", "待验证"], ["未通过", "需整改"], ["待核查", "待核查"]]
        .map(([key, label]) => [key, label, queue.filter(r => status(r) === key).length]),
      ["通过", "已通过", passed],
    ];
    const current = filter || (queue.length ? "待办" : "通过");
    const visible = current === "待办" ? queue : queue.filter(r => status(r) === current);
    const tabs = panel("", tabbar(stages, current) +
      '<div class="pad"><small>在测试环境完成操作后，直接登记结果或导入数据。也可把 Excel 计划发给测试同事，再逐项导入回填表。通过后自动移出待办。</small></div>');
    if (current === "通过") return head + tabs + (passed ? panel("", passedGrid(p, rows)) : empty("暂时没有通过的需求。"));
    return head + tabs + (visible.length
      ? '<div class="cards">' + visible.map(r => taskCard(p, r)).join("") + "</div>"
      : empty("没有符合筛选条件的待办。"));
  }

  function view(t, p) {
    if (t === "execute" || t === "issues") return executePanel(p);
    if (t === "rank") return rankPanel(p);
    if (t === "home")
      return (
        base(
          p.name,
          "验证负责人 " + p.owner + "　/　" + p.client + (p.demo ? "　·　虚构项目与合成测试数据" : ""),
          row(
            btn("导入交接单", "handoff", "", "file-input"),
            btn("整理会议纪要", "parse", "", "scan-text"),
          ),
        ) +
        hero(p) +
        stats(p) +
        solutionIntro(p) +
        panel("怎样完成一次 PoC",
          '<div class="pad stack">' + row(
            btn("1　确认验收标准", "go:req", "light", "clipboard-list"),
            btn("2　执行与复测", "go:execute", "light", "list-todo"),
            btn("3　导出 PDF 或 PPT", "go:report", p.rows.length ? "primary" : "light", "file-check-2"),
          ) + '<small>先和客户约定什么算通过，再按要求实测。可以选择一项或多项需求生成可行性结论，变更标准后要重新验证。</small></div>') +
        panel(
          "最近动态",
          renderLog(db.log.filter((e) => e.id === p.id).slice(0, 3)),
        )
      );
    if (t === "req") {
      const verified = (r) => status(r) !== "待澄清";
      const count = p.rows.filter(verified).length;
      const rows = p.rows.filter((r) => !filter || (filter === "已确认") === verified(r));
      return (
        base(
          "验收标准",
          (p.solution ? "逐条核对实施方式、验收条件和验证方法。" : "逐条核对客户原话、通过标准和确认人。") +
            "点击需求查看详情或改为响应速度、搜索结果测试。",
          row(
            btn("整理会议纪要", "parse", "", "file-input"),
            btn("新增需求", "edit:new", "primary", "plus"),
          ),
        ) +
        panel("",
          tabbar([["", "全部要求", p.rows.length], ["待澄清", "待客户确认", p.rows.length - count], ["已确认", "已确认", count]], filter) +
          standardsGrid(p, rows),
        ) +
        (count ? row(btn("去执行与复测", "go:execute", "light", "arrow-right"),
          "<small>客户确认了标准后，仍需实际测试才能判定是否通过。</small>") : "")
      );
    }
    if (t === "lab") return performancePanel(p);
    if (t === "kb")
      return (
        base(
          "技术资料",
          "保存产品手册中的技术条款。新增版本时保留旧条款，停用条款前可查看哪些需求需要重新确认。",
          row(
            btn("辅助复核", "advisor", "", "sparkles"),
            btn("添加条款", "doc", "primary", "plus"),
          ),
        ) +
        panel(
          "条款版本",
          table(
            ["主题", "手册 / 版本", "条款内容", "关联需求", "状态", "操作"],
            p.docs.map((d, i) =>
              tr(
                "",
                h(d.topic),
                h(d.source + " · v" + d.version),
                h(d.text),
                h(p.rows.filter(r => r.basis === d.id).map(r => r.key).join("、") || "—"),
                chip(d.active ? "生效中" : "已停用", d.active ? "green" : "gray"),
                btn(d.active ? "停用" : "启用", "toggle:" + i, "link"),
              ),
            ),
          ),
        ) +
        panel("", `<details class="pad" id="azureCheck"${p.tools.length ? " open" : ""}>
          <summary><b>核对 Azure 存储配置</b>　${chip("仅 Azure 项目需要", "gray")}</summary>
          <div class="stack"><p>仅在客户使用 Azure 存储时适用。请有权限的同事运行随包的 azure_probe.py，将生成的 JSON 文件导入这里。</p>
          <small>脚本只读取存储设置、角色权限和最近 24 小时的管理事件数量，不修改云资源。配置记录能帮助排查访问问题，实际下载权限仍需用测试账号验证。</small>
          ${row(btn("导入配置文件", "azure", "", "upload"), ...(p.demo ? [btn("演练查询超时", "timeout")] : []))}
          ${p.tools.map(e => `<article>${row(chip(e.state, e.state === "完成" ? "green" : "amber"), h(e.name))}<p>${h(e.detail)}</p></article>`).join("")}
          ${p.tools.length ? row(btn("记录人工核查", "verifyTools")) : ""}
          ${p.fallback ? "<p>人工核查记录　" + h(p.fallback) + "</p>" : ""}</div></details>`)
      );
    return ReportUI.view(p);
  }
  function request(p) {
    return {
      type: "analyst-1",
      task: "poc",
      goal: p.name,
      items: p.rows.map((r) => ({ id: r.key, text: r.raw })),
    };
  }
  function limitText(t) {
    const l = t.result?.limits || t.ranking?.limits;
    if (!l) return "";
    return t.result
      ? "范围 " +
          (l.label || "总计") +
          " · P95 ≤ " +
          l.p95Ms +
          " ms · 错误率 ≤ " +
          l.maxErrorPct +
          "% · 样本 ≥ " +
          l.minSamples
      : "前 " +
          l.k +
          " 条命中率 ≥ " +
          l.minHitPct +
          "% · 禁用文档 0 · 样本 ≥ " +
          l.minSamples;
  }
  function sheets(p) {
    return [
      {
        name: "需求追踪",
        rows: [
          [
            "编号",
            "主题",
            p.solution ? "需求摘要" : "原话",
            "来源",
            "引用条款",
            "确认人",
            "标准",
            "负责人",
            "优先级",
            "截止",
            "版本",
            "结论",
            "整改计划",
            "关联访谈",
            "澄清提示",
            "当前计算门槛",
            ...planColumns(p), ...(p.solution ? ["需核对"] : []),
          ],
          ...p.rows.map((r) => [
            r.key,
            r.title,
            r.raw,
            r.source,
            basis(r, p),
            r.confirmed,
            r.standard,
            r.owner,
            r.priority,
            r.due,
            r.ver,
            status(r),
            r.plan || "",
            interviewTag(r),
            r.reviewNote || "",
            r.type === "功能" ? "" : displays(r),
            ...planColumns(p, r), ...(p.solution ? [planItem(p, r)?.risks || ""] : []),
          ]),
        ],
      },
      {
        name: "测试明细",
        rows: [
          [
            "编号",
            "版本",
            "执行人",
            "时间",
            "环境",
            "观察结果",
            "证据",
            "判定",
            "P95 ms",
            "错误率 %",
            "样本",
            "执行时标准",
            "搜索命中率 %",
            "正确资料排名得分（MRR）",
            "越权题数",
            "条款快照",
            "计算门槛",
            "结果适用范围",
            "执行时确认记录",
            "执行时访谈修订号",
          ],
          ...p.rows.flatMap((r) =>
            r.runs.map((t) => [
              r.key,
              t.ver,
              t.operator,
              t.at,
              t.env,
              t.observed,
              t.evidence,
              t.status,
              t.result?.p95 ?? "",
              t.result?.errorPct ?? "",
              t.result?.n ?? t.ranking?.n ?? "",
              t.standard,
              t.ranking?.hitPct ?? "",
              t.ranking?.mrr ?? "",
              t.ranking?.leaks ?? "",
              basis(t, p),
              limitText(t),
              applicability(r, t),
              t.confirmed || "",
              t.interviewRevision || "",
            ]),
          ),
        ],
      },
      {
        name: "检索失败明细",
        rows: [
          ["需求", "轮次", "题号", "失败原因", "禁用资料", "验收版本", "结果适用范围"],
          ...p.rows.flatMap((r) =>
            r.runs.flatMap((t, j) =>
              (t.ranking?.failures || []).map((f) => [
                r.key,
                j + 1,
                f.id,
                f.reason,
                f.forbidden.join("、"),
                t.ver,
                applicability(r, t),
              ]),
            ),
          ),
        ],
      },
      {
        name: "问题清单",
        rows: [
          ["编号", "主题", "负责人", "期限", "问题", "行动", "澄清提示"],
          ...active(p).map((r) => [
            r.key,
            r.title,
            r.owner,
            r.due,
            execution(r)?.observed || status(r),
            r.plan || "待排期",
            r.reviewNote || "",
          ]),
        ],
      },
    ];
  }
  function report(p) {
    const d = decision(p);
    return [
      "# " + p.client + " · " + p.name,
      ...(p.solution ? [solutionLabel(p), "产品与服务　" + p.solution.components.join("、"), p.solution.summary] : []),
      (p.demo ? "合成演练 · " : "") +
        d.headline +
        "　通过 " +
        d.passed +
        "/" +
        p.rows.length +
        "，必须项缺口 " +
        d.pending.length,
      p.sign
        ? "复核人 " + p.sign.name + "　" + p.sign.at + "　" + p.sign.note
        : "草稿 · 仅供内部复核",
      "## 整改与复测计划",
      ...active(p).map(
        (r) =>
          "- " +
          [r.key, r.title, r.owner, r.due, r.plan || "待排期"].join("　"),
      ),
      "## 验收记录",
      ...p.rows.map((r) =>
        [
          "### " + r.key + " " + r.title + " ｜ " + status(r) + " ｜ v" + r.ver,
          "优先级　" + r.priority + (r.qid ? "　关联访谈 " + interviewTag(r) : ""),
          (planItem(p, r) ? "需求摘要　" : "原话　") + r.raw,
          ...(planItem(p, r) ? ["实施方式　" + planItem(p, r).approach, "需核对　" + planItem(p, r).risks] : []),
          "来源　" + r.source + "　确认人　" + (r.confirmed || "待确认"),
          "能力依据　" + basis(r, p),
          "验收　" + r.standard,
          ...(r.method ? ["验证方法　" + r.method] : []),
          ...(r.type !== "功能" ? ["计算门槛　" + displays(r)] : []),
          ...(r.reviewNote ? ["待澄清　" + r.reviewNote] : []),
          ...r.runs.map(
            (t) =>
              "- v" +
              t.ver +
              "　" +
              [
                applicability(r, t),
                t.status,
                t.interviewRevision ? "访谈第 " + t.interviewRevision + " 版" : "",
                t.ver !== r.ver ? "当时标准 " + t.standard : "",
                t.ver !== r.ver && t.method ? "当时验证方法 " + t.method : "",
                t.env,
                t.observed,
                t.evidence,
                t.operator,
                t.at,
                limitText(t),
              ]
                .filter(Boolean)
                .join(" · ") +
              (t.result
                ? "　P99 " +
                  t.result.p99 +
                  " ms，最大 " +
                  t.result.max +
                  " ms，错误 " +
                  t.result.failed +
                  "/" +
                  t.result.n
                : ""),
          ),
        ].join("\n\n"),
      ),
      "## 工具与核查记录",
      ...p.tools.map((t) => "- " + [t.name, t.state, t.detail].join(" · ")),
      p.fallback || "",
    ].join("\n\n");
  }
  function sameCondition(a, b) {
    if (!a || typeof a !== "object") return Handoff.sameText(a, b);
    return b && Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((key) => a[key] === b[key]);
  }
  function edit(p, i, perf) {
    const r =
        (p.rows[i] && perf
          ? { ...p.rows[i], type: perf === "rank" ? "检索" : "性能" }
          : p.rows[i]) ||
        newRow({ type: perf === "rank" ? "检索" : perf ? "性能" : "功能" }, p),
      m = r.gate || { ...gate, label: "" };
    const pinned = p.docs.filter((d) => d.active || d.id === r.basis);
    const tags = [
      ...new Set([r.topic, ...POC.profiles.map((x) => x[0]), "未归类"]),
    ];
    modal(
      r.key + " · " + testName(r) + "标准",
      input("需求名称", "title", r.title, /[\r\n]/.test(r.title) ? "area" : "text") +
        input(planItem(p, r) ? "需求摘要" : "客户原话", "raw", r.raw, "area") + implementation(p, r) +
        columns(
          input("依据及位置", "source", r.source, /[\r\n]/.test(r.source) ? "area" : "text"),
          opt("确认人及确认记录 · 留空则待澄清", "confirmed", r.confirmed),
        ) +
        columns(
          input("优先级", "priority", r.priority, ["必须", "建议"]),
          input("条款主题", "topic", r.topic, tags),
        ) +
        columns(
          input("负责人", "owner", r.owner),
          input("截止日期", "due", r.due, "date"),
        ) +
        opt("引用技术条款 · 可选，保留指定版本", "basis", r.basis || "", [
          ["", "不引用条款"],
          ...pinned.map((d) => [
            d.id,
            (d.active ? "" : "已停用 · ") +
              d.topic +
              " · " +
              d.source +
              " v" +
              d.version +
              " · " +
              d.text,
          ]),
        ]) +
        input("验收条件与复测环境", "standard", r.standard, "area") +
        opt("如何验证，需要保留哪些证据", "method", r.method, "area") +
        (r.type === "检索"
          ? rankInputs(r.rankGate || { k: 5, minHitPct: 90, minSamples: 20 })
          : r.type === "性能"
            ? columns(
                opt("要测试的接口名称 · 留空代表全部", "label", m.label),
                input(
                  "95% 的请求应在多少毫秒内完成（P95）",
                  "p95Ms",
                  m.p95Ms,
                  "number",
                  'min="1"',
                ),
                input(
                  "最大错误率 %",
                  "maxErrorPct",
                  m.maxErrorPct,
                  "number",
                  'min="0" max="100" step="any"',
                ),
                input(
                  "最少有效请求数",
                  "minSamples",
                  m.minSamples,
                  "number",
                  'min="1"',
                ),
              )
            : "") +
        (r.reviewNote ? note(r.reviewNote, "amber") : "") +
        (!r.confirmed && r.imported?.confirmed
          ? note("上次交接的确认记录仅供核对　" + r.imported.confirmed)
          : "") +
        (r.confirmed
          ? note("改动原话、优先级、依据、验证方法或验收条件后，请更新确认记录。沿用旧记录会退回待澄清，历史结果保留。", "amber")
          : "") +
        (r.type !== "功能" ? note("系统按上方数字判断是否通过。请确认数字、单位和测试环境与客户要求一致。") : ""),
      "保存条件",
      (v) =>
        change("更新 " + r.key + " 验收条件", (d) => {
          const row = d.rows[i] || r;
          v.type = r.type;
          if (r.type === "检索") {
            v.rankGate = {
              k: +v.k,
              minHitPct: +v.minHitPct,
              minSamples: +v.minSamples,
            };
            for (const key of ["k", "minHitPct", "minSamples"]) delete v[key];
          }
          if (r.type === "性能") {
            v.gate = {
              label: v.label,
              p95Ms: +v.p95Ms,
              maxErrorPct: +v.maxErrorPct,
              minSamples: +v.minSamples,
            };
            for (let k of ["label", "p95Ms", "maxErrorPct", "minSamples"])
              delete v[k];
          }
          if (!v.method && !row.method) delete v.method;
          if (!v.basis && !row.basis) delete v.basis;
          if (v.basis && !p.docs.some((o) => o.active && o.id === v.basis))
            throw Error("请选择生效的条款或取消引用");
          const termsChanged = Object.keys(v).some(
            (k) => !["owner", "due", "confirmed"].includes(k) &&
              !sameCondition(v[k], row[k]),
          );
          if (termsChanged && row.confirmed && sameCondition(row.confirmed, v.confirmed)) {
            v.confirmed = "";
            v.reviewNote = "验收条件已变更，请重新登记确认记录。";
          }
          const issue = gateConflict({ ...row, ...v });
          if (issue && v.confirmed) throw Error(issue);
          if (issue) v.reviewNote = issue;
          else if (v.confirmed) v.reviewNote = "";
          else if (termsChanged && !v.reviewNote)
            v.reviewNote = "请核对当前条件并补充客户确认记录。";
          if (execution(row) && (termsChanged || !sameCondition(row.confirmed, v.confirmed)))
            row.ver++;
          Object.assign(row, v);
          if (i === "new") d.rows.push(row);
          d.advice = [];
          d.sign = null;
        }),
      "drawer",
    );
  }
  function perfTest(p, i, csv, name, result = {}) {
    const r = p.rows[i],
      prev = execution(r);
    if (!r.confirmed) return edit(p, i);
    const m = Metrics.evaluate(csv, r.gate, prev?.result);
    modal(
      r.key + " · 核对响应速度和错误率",
      row(chip(m.status, m.pass ? "green" : "red"), h(name)) +
        summary({ result: m }) +
        input(
          "测试环境、并发量与版本",
          "env",
          result.env || (p.demo ? "UAT · 1.1 · 50 并发" : ""),
        ) +
        input("证据文件及位置", "evidence", result.evidence || name) +
        input(
          "结论与限制",
          "observed",
          "P95 " +
            (m.p95 ?? "—") +
            " ms，失败 " +
            m.failed +
            "/" +
            m.n +
            "。" +
            m.issues.join(" "),
          "area",
        ) +
        note(
          "工作台保存统计结果，请另存原始请求记录。复测时核对并发量、数据量和环境是否一致。",
        ),
      "登记本轮结果",
      (v) =>
        change(
          r.key + " 响应速度测试" + m.status,
          (d) => {
            record(d.rows[i], { ...v, result: m, status: m.status });
            d.sign = null;
          },
          tab === "execute" ? tab : "lab",
        ),
    );
  }
  const interviewTag = (r) => r.qid
    ? r.qid + (r.interviewRevision ? " · 第 " + r.interviewRevision + " 版" : " · 未编号")
    : "";
  // 数字变化易被长句掩盖。对同一位置的数值逐项比较，原文始终转义。
  function markedValues(text, other) {
    const numbers = /\d+(?:\.\d+)?[%％]?/g;
    const parts = (text || "—").split(/(\d+(?:\.\d+)?[%％]?)/);
    const compare = (other || "").match(numbers) || [];
    return parts.map((part, i) => i % 2 && part !== compare[(i - 1) / 2]
      ? "<mark>" + h(part) + "</mark>" : h(part)).join("");
  }
  function changeCard(c, i) {
    const { old, next, conflict, stampOnly, local, differences, downgrade, reason } = c;
    const title = h(next.qid + " · " + next.title);
    if (conflict)
      return `<article class="stack"><b>${title}</b>${note(conflict + "。当前 " + interviewTag(old) + "，收到 " + interviewTag(next) + "。", "amber")}</article>`;
    const label = `<label class="accept"><input type="checkbox" name="accept${i}" ${c.checked ? "checked" : ""}> ${title}</label>`;
    if (!old)
      return `<article class="stack">${label}${row(chip("新增需求", "blue"), chip(next.priority), chip(next.confirmed ? "已确认" : "待澄清"))}<p>${h(next.raw)}</p><p>${h(next.standard)}</p></article>`;
    const revision = next.interviewRevision
      ? old.interviewRevision === next.interviewRevision
        ? "访谈第 " + next.interviewRevision + " 版"
        : "访谈 " + (old.interviewRevision || "未编号") + " → " + next.interviewRevision
      : "原格式交接单，需人工核对先后顺序";
    if (stampOnly)
      return `<article class="stack">${label}<p>${h(revision)} · 仅更新访谈修订号，保留本地修改和验收结果。</p></article>`;
    const badges = [
      chip(revision, "gray"),
      chip("验收 v" + old.ver + " → v" + (old.ver + 1), "blue"),
      chip(reason ? "接收后待澄清" : "接收后待验证", "amber"),
    ];
    if (local.length) badges.push(chip("本地已修改", "amber"));
    if (downgrade) badges.push(chip("必须 → 建议 · 移出交付门槛", "red"));
    const details = differences.map((k) => {
      const baseline = local.includes(k)
        ? "<small>上次交接　" + h(old.imported?.[k] || "—") + "</small>"
        : "";
      return `<div class="revision-field"><b>${h(Handoff.fields[k])}</b>${columns(
        "<div><small>当前 PoC</small><p>" + markedValues(old[k], next[k]) + "</p>" + baseline + "</div>",
        "<div><small>本次交接</small><p>" + markedValues(next[k], old[k]) + "</p></div>",
      )}</div>`;
    }).join("");
    const count = old.runs.filter((t) => t.ver === old.ver).length;
    const impact = count ? "现有版本的 " + count + " 轮结果将转为历史，需重新验证。" : "";
    return `<article class="stack">${label}${row(...badges)}${details}${impact || reason ? note(impact + reason, "amber") : ""}</article>`;
  }

  function handoff(j) {
    const { incoming, solution, existing, previous } = Handoff.prepare(db.projects, j);
    const n = incoming.filter((r) => r.confirmed).length;
    if (existing) {
      const position = db.projects.indexOf(existing);
      const diff = solution ? [] : Handoff.review(existing, incoming);
      if (!diff.length) {
        const page = solution ? "execute" : "req";
        if (j.noExternal && !existing.noExternal)
          return change("已按交接单限制外部 AI", (_, d) => { d.projects[position].noExternal = true; }, page, position);
        index = position;
        go(page);
        toast("已有对应项目，当前没有变更");
        return;
      }
      const selectable = diff.some((c) => !c.conflict);
      const selected = (sel) => diff.filter((c, i) => !c.conflict && sel["accept" + i]);
      modal(
        "核对访谈变更 · " + existing.name,
        (selectable
          ? '<div id="impact" role="status"></div>' +
            "<p>勾选后用本次交接替换所列字段，保留负责人、排期、整改计划和历史轮次。修改报告内容会撤销复核。</p>"
          : note("以下记录未接收。请向访谈负责人索取最新交接单。")) +
          diff.map(changeCard).join(""),
        selectable ? "应用勾选的变更" : "",
        selectable ? (sel) => {
          const changes = selected(sel);
          const ids = changes.map(({ next }) => interviewTag(next) + " " + next.priority);
          return change(
            "接收访谈变更 " + changes.length + " 条 · " + cut(ids.join("、"), 200),
            (_, d) => {
              Handoff.apply(d.projects[position], changes, newRow);
              if (j.noExternal) d.projects[position].noExternal = true;
            },
            "req",
            position,
          );
        } : null,
        "wide",
      );
      if (selectable) {
        const form = $("#dialogform");
        const refresh = () => {
          const chosen = selected(Object.fromEntries(new FormData(form)));
          const draft = { ...existing, rows: existing.rows.map((r) => ({ ...r })) };
          if (chosen.length) Handoff.apply(draft, chosen, newRow);
          const before = decision(existing), after = decision(draft);
          $("#impact").innerHTML = note(
            "已选 " + chosen.length + " 条　·　必须项缺口 " + before.pending.length +
            " → " + after.pending.length + "　·　" +
            (before.headline === after.headline ? after.headline : before.headline + " → " + after.headline),
            chosen.some((c) => c.downgrade) ? "amber" : "",
          );
          form.querySelector("[type=submit]").disabled = !chosen.length;
        };
        form.onchange = refresh;
        refresh();
      }
      return;
    }
    modal(
      "从 Fieldbrief 建立验证范围",
      note(
        n + " 条已确认，另有 " + (incoming.length - n) + " 条待澄清。不会自动判为通过。",
      ) +
        (j.noExternal ? note("本项目沿用 Fieldbrief 的隐私设置，限制外部 AI。") : "") +
        (previous ? note("将建立新版验证项目。此前的结果留在 v" + previous.solution.version + "，新版需重新验证。", "amber") : "") +
        solutionIntro({solution}) +
        commonProject(solution ? {...j, name: String(j.name || solution.name).slice(0, 59) + " · v" + solution.version} : j) +
        incoming.map((r) =>
          `<article>${row(chip(r.confirmed ? "已确认" : "待澄清"), chip(r.priority), h(interviewTag(r)))}<b>${h(r.interviewQuestion)}</b>${r.raw === r.interviewQuestion ? "" : "<p>" + h(r.raw) + "</p>"}${implementation({solution}, r)}<small>验收条件　${h(r.standard || "待补充")}</small>${r.method ? "<small>验证方法　" + h(r.method) + "</small>" : ""}</article>`,
        ).join(""),
      "建立项目",
      (v) => {
        const project = blank({ ...v, transfer: j.id, demo: !!j.demo, noExternal: !!j.noExternal,
          ...(solution ? {solution} : {}) });
        incoming.forEach((r, i) => {
          if (j.items[i].protocol === "retrieval-v1" && j.demo && r.confirmed) {
            r.type = "检索";
            r.rankGate = { k: 5, minHitPct: 90, minSamples: 20 };
          }
          project.rows.push(newRow(r, project));
        });
        if (solution) return change("接收方案 " + solutionLabel(project), (_, draft) => {
          for (const old of draft.projects) {
            if (old.transfer === j.id) old.supersededBy = solution.version;
          }
          draft.projects.push(project);
        }, "execute", db.projects.length);
        return addProject(
          project,
          "接收调研交接单",
          project.rows.some((r) => r.type === "检索") ? "rank" : "req",
        );
      },
    );
  }
  function manualTest(p, i, result = {}) {
    const r = p.rows[i];
    return modal(
      r.key + " · 第 " + (r.runs.length + 1) + " 轮",
      note("预期条件　" + r.standard) +
        (r.method ? note("验证方法　" + r.method) : "") +
        input("环境及版本", "env", result.env) +
        input("实际观察", "observed", result.observed, "area") +
        input("证据位置或工单编号", "evidence", result.evidence) +
        input("核验结果", "status", result.status || "待核查", ["待核查", "未通过", "通过"]),
      "保存执行记录",
      (v) =>
        change(r.key + " " + v.status, (d) => {
          record(d.rows[i], v);
          d.sign = null;
        }),
    );
  }
  function act(cmd, x, y, z, p) {
    const r = p.rows[x];
    switch (cmd) {
      case "briefing":
      case "validationReport":
        return ReportUI.act(p,cmd);
      case "report":
        return ReportUI.act(p,x);
      case "new":
        return modal(
          "新建验证项目",
          commonProject() +
            note("新项目默认限制外部 AI，可在侧栏「资料隐私」调整。创建后可从纪要提取需求，也可添加功能、响应速度或搜索结果测试。") +
            btn("从调研交接单建立", "handoff", "", "file-input"),
          "创建项目",
          (v) => addProject(blank(v)),
        );
      case "handoff":
        return jsonFile(handoff);
      case "edit":
        return edit(p, x, y === "rank" ? "rank" : y === "perf");
      case "detail": {
        const hits = POC.retrieve(
          r,
          p.docs,
          POC.profiles.find((o) => o[0] === r.topic)?.[1] || "云平台",
        );
        return modal(
          r.key + "　" + r.title,
          row(stateTag(r), chip("v" + r.ver), h(r.owner), h(r.due), h(interviewTag(r))) +
            (r.reviewNote ? note(r.reviewNote, "amber") : "") +
            `<div><h3>${planItem(p, r) ? "需求摘要" : "客户原话"}</h3><blockquote>${h(r.raw)}</blockquote><small>${h(r.source)}　${h(r.confirmed || "待确认")}</small></div><div><h3>验收条件</h3>${h(r.standard)}<small>${h(r.type !== "功能" ? displays(r) : "")}</small></div>` +
            implementation(p, r) +
            (r.method ? note("验证方法　" + r.method) : "") +
            row(
              ...(status(r) === "待澄清" ? [btn("确认验收标准", "edit:" + x, "primary", "pencil")] :
                [btn(testButton(r), "test:" + x, "primary", "play"),
                 ...(r.type === "性能" && p.demo ? [btn("演练复测", "sample:" + x + ":2", "light")] : []),
                 btn("修改标准", "edit:" + x)]),
              btn("分派与排期", "plan:" + x),
              ...(r.type === "功能"
                ? [
                    btn("转为响应速度测试", "edit:" + x + ":perf"),
                    btn("转为搜索结果测试", "edit:" + x + ":rank"),
                  ]
                : []),
            ) +
            (r.plan ? note("下一步　" + r.plan) : "") +
            `<details><summary>检索到 ${hits.length} 条参考条款</summary>${hits.length > 1 ? note("多条资料请核对版本及适用性。", "amber") : ""}${hits.map((t) => `<blockquote>${h(t.source + " v" + t.version + "　" + t.text)}</blockquote>`).join("")}</details><h3>执行历史</h3>` +
            trail(r),
          "",
          null,
          "drawer",
        );
      }
      case "plan":
        return modal(
          "安排下一步 · " + r.key,
          columns(
            input("负责人", "owner", r.owner),
            input("截止日期", "due", r.due, "date"),
          ) + input("整改、澄清或复测计划 · 会写入客户汇报", "plan", r.plan, "area"),
          "保存安排",
          (v) =>
            change("分派 " + r.key + " 给 " + v.owner, (d) => {
              Object.assign(d.rows[x], v);
              d.sign = null;
            }),
        );
      case "executionBook":
        return save(
          p.name + (r ? "-" + r.key : "") + "-PoC执行计划.xlsx",
          OfficeIO.xlsx(executionBook(p, r ? [r] : roundRows(p))),
        );
      case "loadResult":
        return pick(".xlsx", (text, name) => {
          const result = readResult(p, r, text);
          if (r.type === "性能") return perfTest(p, x, result.csv, name, result);
          if (r.type === "检索") return rankTest(p, x, result.csv, name, result);
          return manualTest(p, x, result);
        });
      case "test":
        if (status(r) === "待澄清") return edit(p, x);
        if (r.type === "检索")
          return pick(".csv,.txt,.tsv,.xlsx", (csv, name) =>
            rankTest(p, x, csv, name),
          );
        if (r.type === "性能")
          return pick(".csv,.txt,.tsv,.xlsx", (csv, name) =>
            perfTest(p, x, csv, name),
          );
        return manualTest(p, x);
      case "rankCsv":
        return save(
          "ranking-" + (x || "template") + ".csv",
          x ? Ranking.sample(+x) : Ranking.template(),
        );
      case "inspect": {
        const m = Ranking.evaluate(Ranking.sample(+x), {
          k: 5,
          minHitPct: 90,
          minSamples: 20,
        });
        return modal(
          "只读演练 · 不计入当前项目",
          tagRank(m) +
            rankChart(m) +
            btn(
              x === "1" ? "查看复测" : "查看首测",
              "inspect:" + (x === "1" ? 2 : 1),
            ),
        );
      }
      case "rankSetup":
        return edit(p, "new", "rank");
      case "rankExample":
        return rankTest(p, x, Ranking.sample(+y), "合成题库 · 第 " + y + " 轮");
      case "sample":
        return perfTest(p, x, Metrics.sample(+y), "演练 · round-" + y + ".csv");
      case "csv":
        return save(
          x ? "round-" + x + ".csv" : "template.csv",
          x ? Metrics.sample(+x) : Metrics.template(),
        );
      case "parse":
        return modal(
          "从客户会议中提取需求",
          btn("读取 Word / Excel / 文本", "readNotes", "", "file-up") +
            input("会议或资料名称", "source", p.demo ? "门户需求访谈" : "") +
            input(
              "原始记录 · 可直接粘贴",
              "raw",
              p.demo
                ? "管理员希望尽快查到下载记录。新增 500 GB 文件后要求能完整下载。"
                : "",
              "area",
              'style="min-height:150px"',
            ) +
            input("领域", "domain", "云平台", ["云平台", "设备选型"]) +
            note("逐句拆分，保留未知表述。所有新增条目须人工确认后才可执行。"),
          "核对提取结果",
          (v) => {
            const items = POC.analyze({
              domain: v.domain,
              input: v.raw,
              docs: p.docs,
            }).filter(
              (r) =>
                !p.rows.some((a) => a.raw === r.raw && a.topic === r.topic),
            );
            if (!items.length || items.length > 100)
              throw Error("没有新条目或超过 100 条，请分批录入");
            modal(
              "核对 " + items.length + " 条候选需求",
              items
                .map(
                  (t, i) =>
                    `<article><label><input type="checkbox" name="r${i}" checked> ${h(t.topic + " · " + t.raw)}</label><small>${h(t.ask)}</small>${t.vague ? chip("需要澄清", "amber") : ""}${t.conflict ? chip("条款有差异", "red") : ""}${opt("拟定验收标准", "s" + i, t.standard, "area")}</article>`,
                )
                .join(""),
              "录入待澄清",
              (sel) => {
                if (!items.some((_, i) => sel["r" + i]))
                  throw Error("请至少选一条");
                return change(
                  "从纪要录入候选需求",
                  (d) => {
                    items.forEach((t, i) => {
                      if (sel["r" + i])
                        d.rows.push(
                          newRow(
                            {
                              title: t.topic + " · " + cut(t.raw, 18),
                              raw: t.raw,
                              topic: t.topic,
                              standard: sel["s" + i],
                              source: v.source,
                            },
                            d,
                          ),
                        );
                    });
                    d.sign = null;
                    d.advice = [];
                  },
                  "req",
                );
              },
            );
          },
        );
      case "readNotes":
        return pick(".docx,.xlsx,.txt,.csv,.md", (v, n) => {
          $("[name=raw]").value = v;
          $("[name=source]").value = n;
        });
      case "doc":
        return modal(
          "添加技术条款",
          input(
            "主题",
            "topic",
            "访问隔离",
            POC.profiles.map((t) => t[0]),
          ) +
            columns(input("手册或文档名称", "source"), input("版本号", "version")) +
            input("条款原文", "text", "", "area") +
            note("每次添加都会保留一条独立记录。新版不会替换旧版，如旧版已失效请手动停用。"),
          "加入资料库",
          (v) =>
            change("添加技术条款", (d) =>
              d.docs.push({
                ...v,
                id: uid(),
                domain: POC.profiles.find((t) => t[0] === v.topic)[1],
                active: true,
              }),
            ),
        );
      case "toggle": {
        const doc = p.docs[x],
          linked = p.rows.filter((r) => r.basis === doc.id);
        const toggle = () =>
          change("切换条款状态", (d) => {
            d.docs[x].active = !d.docs[x].active;
            if (doc.active)
              for (const r of d.rows)
                if (r.basis === doc.id) {
                  r.confirmed = "";
                  r.ver++;
                  r.reviewNote = "依据已停用，重新确认条件和条款版本。";
                }
            if (linked.length) d.sign = null;
          });
        if (doc.active && linked.length)
          return modal(
            "核对影响范围",
            note("以下需求引用了本条款，停用后将回到待澄清。", "amber") +
              linked
                .map((r) => "<p>" + h(r.key + " " + r.title) + "</p>")
                .join(""),
            "确认停用",
            toggle,
          );
        return toggle();
      }
      case "azure":
        return jsonFile((j) => {
          if (
            j.type !== "azure-v1" ||
            !j.events?.length ||
            !j.events.every((t) =>
              ["state", "name", "detail"].every(
                (k) => typeof t[k] === "string",
              ),
            )
          )
            throw Error("请选择由 azure_probe.py 导出的 Azure 配置文件（JSON）。");
          return change("导入 Azure 配置文件", (d) => {
            d.tools = j.events;
            d.fallback = "";
            d.sign = null;
          });
        });
      case "timeout":
        return change("演练权限查询超时", (d) => {
          d.tools = POC.tools("持续超时");
          d.fallback = "";
          d.sign = null;
        });
      case "verifyTools":
        return modal(
          "记录 Azure 配置核查结果",
          input("替代依据、核对人和剩余风险", "fallback", p.fallback, "area"),
          "记录复核",
          (v) =>
            change("人工核查工具结果", (d) => {
              d.fallback = v.fallback;
              d.sign = null;
            }),
        );
      case "sign":
        if (!p.rows.length) throw Error("请先建立验收范围");
        if (POC.needsHandoff(p) && !p.fallback)
          throw Error("请到「技术资料」展开「核对 Azure 存储配置」，记录人工核查结果。");
        return modal(
          "复核本版报告",
          note(
            "当前判断为「" +
              decision(p).headline +
              "」。复核会保留失败项，不改变验收结论。",
          ) + input("复核意见与剩余风险", "note", "", "area"),
          "确认复核",
          (v) =>
            change(
              "复核验收报告",
              (d) => (d.sign = { name: who(), at: now(), ...v }),
            ),
        );
    }
  }
  return {
    id: "bridge",
    brand: "PoC Bridge",
    nav,
    seed,
    validate,
    view,
    act,
    request,
    sheets,
    planItem,
    roundRows,
    selectRound,
    executionBook,
    readResult,
    report,
    handoff,
    status,
    decision,
    thresholdText,
    extraThreshold,
    remaining,
    record,
    search: (p) =>
      p.rows.map((r, i) => [
        r.title + " " + r.raw + " " + r.owner,
        "detail:" + i,
      ]),
    get help() {
      return (
        note(
          "门户演练已有首测结果。进入「响应速度测试」，点「演练复测」。速度达标后，仍需在「执行与复测」处理下载记录漏记的问题。",
        ) +
        note(
          "真实项目先在「验收标准」记录客户原话和通过条件。测试人员在授权环境操作，售前登记结果。条件变化后需重测。在「PoC 验证报告」选择要汇报的需求，再导出 PDF 或 PPT。",
        )
      );
    },
  };
})();
