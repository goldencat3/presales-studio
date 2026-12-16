const tabs = ["调研任务", "筛选资料", "核对证据", "拜访简报"];
const E = Research;
let s = E.create(),
  term = "",
  idx = 0,
  started = 0;
function pause() {
  if (started) {
    s.seconds += Math.floor((Date.now() - started) / 1000);
    started = 0;
  }
}
function clock() {
  return s.seconds + (started ? Math.floor((Date.now() - started) / 1000) : 0);
}
setInterval(() => {
  if ($("ticks")) $("ticks").textContent = clock() + " 秒";
}, 500);
function changeCase(n) {
  if (!confirm("切换将替换当前工作，请先保存需要保留的进度。")) return render();
  s = E.create(n);
  idx = 0;
  started = 0;
  term = "";
  navigate(0);
}
function go(n) {
  if (n && !s.topic.trim()) return toast("请先填写调研对象");
  if (n === 2 && !s.cards.length) {
    add();
    return;
  }
  if (n === 3) pause();
  navigate(n);
}
function backup() {
  save("fieldbrief-progress.json", {
    type: "fieldbrief-progress-1",
    s: { ...s, seconds: clock() },
  });
}
function restore() {
  loadJson((j) => {
    const progress = j.type === "fieldbrief-progress-1";
    const d = progress ? j.s : j;
    if (
      (!progress && j.type !== "fieldbrief-1") ||
      !Array.isArray(d.cards) ||
      !["客户拜访", "竞品比较"].includes(d.mode) ||
      typeof d.topic !== "string" ||
      !d.cards.every((c) =>
        Object.keys(E.card()).every(
          (k) =>
            typeof E.card()[k] !== "string" ||
            c[k] === undefined ||
            typeof c[k] === "string",
        ),
      )
    )
      throw Error();
    const next = {
      ...E.create(3),
      ...d,
      cards: d.cards.map((c) => ({
        ...E.card(),
        ...c,
        approved: progress && c.approved === true,
        excluded: progress && c.excluded === true,
      })),
    };
    if (
      !["reviewer", "engine", "raw", "conditions", "questions", "scene"].every(
        (k) => typeof next[k] === "string",
      ) ||
      !next.topic.trim() ||
      !Array.isArray(next.invalid) ||
      !Array.isArray(next.edits) ||
      !next.edits.every((x) => typeof x === "string") ||
      !Number.isFinite(next.seconds)
    )
      throw Error();
    if (!progress) {
      next.edits = [];
      next.reviewer = "";
      next.conditions = "";
      next.questions = "";
      next.seconds = 0;
    }
    if (!confirm("导入会替换当前内容，是否继续？")) return;
    s = next;
    term = "";
    idx = 0;
    started = 0;
    navigate(1);
    toast(progress ? "已恢复本地进度" : "已导入调研包，原始草稿和证据需复核");
  });
}
function setGoal(k, v) {
  s[k] = v;
  if (k === "mode") return render();
  $("plan").innerHTML = plan();
  $("titleMode").textContent = s.mode;
}
function plan() {
  return E.plans(s)
    .map(
      (t, i) =>
        `<div class="line"><span class="eyebrow">0${i + 1}　</span>${esc(t)}</div>`,
    )
    .join("");
}
function home() {
  return `<div class="grid"><section class="stack"><div class="row between"><h2>本次想弄清什么？</h2>${pill("售前调研")}</div>
 <label>调研对象<input value="${esc(s.topic)}" oninput="setGoal('topic',this.value)" placeholder="如产品 A 与产品 B"></label>
 <label>交付模板<select onchange="setGoal('mode',this.value)">${opt(["客户拜访", "竞品比较"], s.mode)}</select></label>
 <label>业务场景与决策目标<textarea rows="4" oninput="setGoal('scene',this.value)">${esc(s.scene)}</textarea></label>
 <div class="row between"><small>更改目标会保留现有证据，换客户请新建。</small>${btn("筛选资料 →", "go(1)", "primary")}</div></section>
 <div class="stack"><section><div class="row between"><h2>调研拆解</h2><span class="pill neutral" id="titleMode">${esc(s.mode)}</span></div><div id="plan">${plan()}</div></section>
 <section class="stack"><div class="row between"><h2>GPT Researcher</h2>${pill("可选接入", "neutral")}</div><p class="muted">当前页面不自动联网。运行配套的 research.py 后导入 JSON，或直接使用内置公开摘录与自备资料。</p>
 ${btn("导入调研包", "restore()")}<details><summary>查看联网命令</summary><pre>python research.py --live ${s.mode === "竞品比较" ? "--compare " : ""}--topic "公开调研主题"</pre><small>需另行配置模型与搜索服务。可能产生费用。</small></details></section></div></div>`;
}
function add() {
  s.cards.push(E.card());
  idx = s.cards.length - 1;
  term = "";
  go(2);
}
function openCard(i) {
  idx = i;
  go(2);
}
function tint(a) {
  return a.conflict
    ? "bad"
    : a.group === "待验证"
      ? "warn"
      : a.group === "公开事实"
        ? ""
        : "neutral";
}
function renderCards() {
  const audit = E.audit(s.cards);
  return (
    E.search(s, term)
      .map(({ i }) => {
        const c = s.cards[i],
          a = audit[i];
        return `<article><div class="row">${pill("S" + (i + 1), "neutral")}${pill(a.reason, tint(a))}${btn("审核 →", "openCard(" + i + ")", "link push")}</div>
 <h3>${esc(c.claim || "未命名记录")}</h3><p class="muted">${esc(c.title)} · 来源时间 ${esc(c.date)}</p><div class="note">${esc(c.quote || c.text.slice(0, 140) || "暂无原句")}</div><div class="row between">${link(c.url)}${btn(c.excluded ? "恢复" : "排除", "exclude(" + i + ")", "link")}</div></article>`;
      })
      .join("") || "<p>没有匹配记录，可新增一条资料。</p>"
  );
}
function exclude(i) {
  const c = s.cards[i];
  if (!c.excluded) {
    const note = prompt("排除依据（如版本过期）");
    if (!note?.trim()) return;
    c.note = note;
  }
  c.excluded = !c.excluded;
  c.approved = false;
  log(i, c.excluded ? "排除" : "恢复");
  render();
}
function metrics() {
  const a = E.audit(s.cards);
  return stats([
    [a.filter((x) => x.group === "公开事实").length, "已核事实"],
    [a.filter((x) => x.group === "待验证").length, "待验证"],
    [a.filter((x) => x.conflict).length, "冲突记录"],
  ]);
}
function selection() {
  return `<div class="grid"><section class="stack"><div class="row between"><h2>资料卡 · ${s.cards.length} 条</h2>${btn("＋ 录入证据", "add()", "primary")}</div><input aria-label="搜索已有资料" placeholder="在已有资料中检索 · 空格分隔关键词" value="${esc(term)}" oninput="term=this.value;$('list').innerHTML=renderCards()"><div id="list" class="stack">${renderCards()}</div></section>
 <aside class="stack">${metrics()}<section class="stack"><h2>来源审查</h2><p>${esc(s.topic)}</p><p class="muted">同一主张与网址自动去重。相同口径的不同值会标记冲突。只有逐字匹配且经人工复核的条目才进入公开事实。</p>${btn("开始逐条核查 →", "openCard(0)", "primary")}${btn("记录无效检索", "invalid()")}<small>无效检索 ${s.invalid.length} 条</small><small>${esc(s.invalid.slice(-5).join(" / "))}</small></section>
 ${s.raw ? `<details><summary>查看上游未核草稿</summary><pre>${esc(s.raw)}</pre></details>` : ""}</aside></div>`;
}
function invalid() {
  const t = prompt("输入检索词与无效原因");
  if (t?.trim()) {
    s.invalid.push(t);
    render();
  }
}
function log(i, what) {
  s.edits.push(stamp() + " S" + (i + 1) + " " + what);
}
function update(k, v) {
  let c = s.cards[idx];
  if (c[k] === v) return;
  c[k] = v;
  c.approved = false;
  log(idx, "更新 " + k);
  render();
}
function approve() {
  const c = s.cards[idx],
    a = E.audit(s.cards)[idx];
  if (c.approved) {
    c.approved = false;
    log(idx, "撤销");
    render();
    return;
  }
  if (a.reason !== "待人工复核")
    return toast("请先补齐依据、核对类型并处理冲突");
  if (!s.reviewer.trim()) return toast("请填写审核人");
  if (confirm("已核实原文、适用范围和版本，确认它能支持这项主张？")) {
    c.approved = true;
    log(idx, "核实 · " + s.reviewer);
    render();
  }
}
function timerBar() {
  return `<div class="row">${btn(started ? "暂停计时" : "开始计时", "toggleTime()")}<b id="ticks">${clock()} 秒</b><small>人工核查与修改</small></div>`;
}
function toggleTime() {
  if (started) pause();
  else started = Date.now();
  render();
}
function edit() {
  const c = s.cards[idx],
    a = E.audit(s.cards)[idx];
  const f = (k, label, n) =>
    `<label>${label}${n ? `<textarea rows="${n}" oninput="draft('${k}',this.value)">${esc(c[k])}</textarea>` : `<input value="${esc(c[k])}" oninput="draft('${k}',this.value)">`}</label>`;
  return `<div class="grid"><section class="stack"><div class="row between"><h2>核查 S${idx + 1} / ${s.cards.length}</h2><div class="row">${btn("上一条", "openCard(" + ((idx + s.cards.length - 1) % s.cards.length) + ")")}${btn("下一条", "openCard(" + ((idx + 1) % s.cards.length) + ")")}</div></div>
 ${f("claim", "结论或问题", 2)}<label>类型<select onchange="update('kind',this.value)">${opt(E.types, c.kind)}</select></label>
 <div class="split">${f("field", "主体、版本与指标（冲突分组）")}${f("value", "取值（含单位）")}</div>
 <div class="split">${f("title", "来源标题")}${f("date", "来源时间")}</div>${f("url", "来源网址")}<div id="outLink">${link(c.url)}</div>${f("text", "原始摘录 · 核对来源后粘贴", 4)}${f("quote", "支持结论的原文短句", 2)}${f("note", "复核意见或排除原因")}
 </section><aside class="stack"><section class="stack">${timerBar()}<div id="current">${pill(a.reason, tint(a))}</div><p class="muted">文字匹配不能证明语义正确。请核对产品、版本和原文上下文。修改证据会撤回本条审批。</p>
 <label>审核人<input value="${esc(s.reviewer)}" oninput="s.reviewer=this.value"></label><button class="primary" id="ok" onclick="approve()">${c.approved ? "撤销确认" : "确认原文支持此主张"}</button>
 <div class="row between">${btn(c.excluded ? "恢复此条" : "排除此条", "exclude(idx)")}${btn("预览报告 →", "go(3)", "link")}</div></section>
 <section><h2>同口径记录</h2><div id="related">${related()}</div></section></aside></div>`;
}
function related() {
  return (
    s.cards
      .map((c, i) =>
        i !== idx &&
        c.field &&
        c.field.replace(/\s/g, "") === s.cards[idx].field.replace(/\s/g, "")
          ? `<div class="line">${btn("S" + (i + 1), "openCard(" + i + ")", "link")} ${esc(c.value)} · ${esc(c.claim)}${c.excluded ? "（已排除）" : ""}</div>`
          : "",
      )
      .join("") || '<p class="muted">暂无其他同口径记录。</p>'
  );
}
function draft(k, v) {
  let c = s.cards[idx];
  c[k] = v;
  c.approved = false;
  if (!s.edits.at(-1)?.endsWith(" S" + (idx + 1) + " 修改 " + k))
    log(idx, "修改 " + k);
  let a = E.audit(s.cards)[idx];
  $("current").innerHTML = pill(a.reason, tint(a));
  $("related").innerHTML = related();
  $("ok").textContent = "确认原文支持此主张";
  $("outLink").innerHTML = link(c.url);
}
function reportView() {
  return `<div class="grid"><section class="stack"><div class="row no-print">${btn("打印 / PDF", "window.print()")}${btn("导出简报", "save('brief.md',E.report(s))", "primary")}${btn("导出审核记录", "save('audit.json',{edits:s.edits,invalid:s.invalid,seconds:s.seconds,config:s.config})")}</div><pre id="preview">${esc(E.report(s))}</pre></section>
 <aside class="stack no-print">${metrics()}<section class="stack"><h2>完善交付</h2><label>实施条件<textarea rows="4" placeholder="注明权限、数据范围、接入要求" oninput="s.conditions=this.value;preview()">${esc(s.conditions)}</textarea></label><label>访谈问题<textarea rows="5" oninput="s.questions=this.value;preview()">${esc(s.questions)}</textarea></label>${btn("生成访谈提纲与实施检查项", "outline()")}<small>根据当前模板和待验证条目拟稿，请根据实际情况修改。</small></section><details><summary>编辑记录 · ${s.edits.length}</summary><pre>${esc(s.edits.join("\n"))}</pre></details></aside></div>`;
}
function preview() {
  $("preview").textContent = E.report(s);
}
function outline() {
  if (
    (s.conditions || s.questions) &&
    !confirm("重新生成将替换当前提纲，继续吗？")
  )
    return;
  const comp = s.mode === "竞品比较";
  s.conditions = comp
    ? "统一地域、版本、用量、服务时段和报价周期。记录不可比项，验证迁移和退出成本。"
    : "试点前由业务负责人确认可用数据、授权范围、当前流程和验收口径。";
  const a = E.audit(s.cards);
  s.questions = [
    comp
      ? "两个方案能否使用同一组业务数据进行验证？"
      : "最近一次完成这项工作时，最耗时的是哪一步？",
    ...s.cards.flatMap((c, i) =>
      a[i].group === "待验证"
        ? [
            /预算/.test(c.claim)
              ? "目前评估到哪一步？部署方式、预算和审批由谁负责确认？"
              : /官网|公开/.test(c.claim)
                ? "贵团队实际使用过「" +
                  c.claim +
                  "」中提及的功能吗？能否带我们走一遍？"
                : "关于「" + c.claim + "」，实际适用范围和依据是什么？",
          ]
        : [],
    ),
  ]
    .map((v, i) => i + 1 + ". " + v)
    .join("\n");
  render();
}
function render() {
  $("mode").textContent = s.engine + "   /   " + (s.topic || "新任务");
  $("actions").innerHTML =
    `<select aria-label="切换调研样例" onchange="if(this.value)changeCase(+this.value)"><option value="">切换样例 / 新建</option>${E.samples.map(([n], i) => `<option value="${i}">${n || "空白任务"}</option>`).join("")}</select>` +
    btn("导入调研包", "restore()");
  frame([home, selection, edit, reportView][tab]());
}
render();
