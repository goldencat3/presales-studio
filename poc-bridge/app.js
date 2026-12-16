const tabs = ["需求整理", "证据与工具", "人工核验", "交付报告"];
const E = POC;
let s = E.create();
function reset() {
  s.approved = "";
  s.rows = [];
  s.tools = [];
  s.handoff = "";
  s.advice = "";
}
function bind(key, value) {
  s[key] = value;
  reset();
}
function swap(i) {
  if (
    (s.input || s.rows.length) &&
    !confirm("切换将替换当前项目。请先保存需要保留的进度。")
  )
    return render();
  s = E.create(i);
  navigate(0);
}
function backup() {
  save("poc-progress.json", { type: "bridge-1", data: s, tab });
}
function restore() {
  loadJson((j) => {
    if (
      j.type !== "bridge-1" ||
      !Array.isArray(j.data?.docs) ||
      !Array.isArray(j.data.rows) ||
      !Array.isArray(j.data.tools) ||
      !j.data.docs.every((d) => typeof d.text === "string") ||
      !j.data.rows.every(
        (r) =>
          typeof r.note === "string" &&
          typeof r.raw === "string" &&
          typeof r.standard === "string",
      )
    )
      throw Error();
    if (
      !["name", "domain", "input", "policy", "reviewer", "advice"].every(
        (k) => typeof j.data[k] === "string",
      )
    )
      throw Error();
    if (
      j.data.cloud !== null &&
      (!Array.isArray(j.data.cloud) || !j.data.cloud.length)
    )
      throw Error();
    if (j.data.rows.length) {
      const actual = E.analyze(j.data);
      if (actual.length !== j.data.rows.length) throw Error();
      j.data.rows = actual.map((r, i) => {
        const v = j.data.rows[i];
        if (v.raw !== r.raw || v.id !== r.id || v.topic !== r.topic)
          throw Error();
        return {
          ...r,
          standard: v.standard,
          sourceId: v.sourceId,
          note: v.note,
          status: v.status,
          clarified: String(v.clarified || ""),
        };
      });
    }
    const before = s;
    try {
      s = j.data;
      s.approved = "";
      navigate(s.rows.length ? 2 : 0);
      toast("已恢复工作底稿，请重新审核");
    } catch (e) {
      s = before;
      navigate(0);
      throw e;
    }
  });
}
function run() {
  if (!s.input.trim() || !s.name.trim()) return toast("填写项目名称和客户原话");
  if (!s.rows.length) {
    s.rows = E.analyze(s);
    s.tools = E.tools(s.policy, s.cloud);
  }
  if (!s.rows.length) return toast("需要至少一条有效需求");
  navigate(1);
}
function go(n) {
  if (n && !s.rows.length) return run();
  navigate(n);
}
function add() {
  const [source, version, text] = ["src", "ver", "doc"].map((id) =>
    $(id).value.trim(),
  );
  if (!source || !version || !text) return toast("请补齐来源、版本和条款");
  if (
    s.rows.length &&
    !confirm("更新知识库将清空旧审核，请先保存进度。继续吗？")
  )
    return;
  s.docs.push({
    id: "K" + (s.docs.length + 10),
    topic: $("topic").value,
    domain: s.domain,
    source,
    version,
    text,
    active: true,
  });
  reset();
  render();
  toast("已加入当前版本。可在资料库中停用旧版。");
}
function toggle(i) {
  if (s.rows.length && !confirm("更改证据会清空旧审核，继续吗？")) return;
  s.docs[i].active = !s.docs[i].active;
  reset();
  render();
}
function start() {
  const options = E.profiles
    .filter((x) => x[1] === s.domain)
    .map((x) => x[0])
    .concat("未归类");
  return `<div class="grid"><section class="stack"><div class="row between"><h2>把客户原话变成可验收的需求</h2>${pill(s.domain)}</div>
 <div class="split"><label>项目名称<input value="${esc(s.name)}" oninput="bind('name',this.value)"></label><label>验证方向<select onchange="bind('domain',this.value);s.policy=s.domain==='设备选型'?'现场核验':'正常返回';s.cloud=null;render()">${opt(["云平台", "设备选型"], s.domain)}</select></label></div>
 <label>客户原话或会议纪要<textarea rows="7" oninput="bind('input',this.value)" placeholder="每行写一条需求，保留数字和约束。">${esc(s.input)}</textarea></label>
 <small>按换行、句号或分号拆分。未识别的句子交人工处理。修改本页内容会重置核验，请先保存进度。</small>
 <div class="row between"><span class="muted">本地提取 · 不发送客户数据</span>${btn("整理需求与检索证据 →", "run()", "primary")}</div></section>
 <div class="stack"><section class="stack"><div class="row between"><h2>验证环境</h2>${pill(s.cloud ? "导入快照" : s.domain === "云平台" ? "模拟 Azure" : "设备演练", "warn")}</div>
 ${s.domain === "云平台" ? `<label>模拟工具响应<select onchange="bind('policy',this.value);s.cloud=null;render()">${opt(["正常返回", "重试成功", "持续超时"], s.policy)}</select></label><div class="row">${btn("导入 Azure 查询结果", "importCloud()")}${s.cloud ? btn("恢复模拟", "bind('cloud',null);render()", "link") : ""}</div><small>可用 azure_probe.py 读取授权环境。管理日志和角色列表不能替代实际下载测试。</small>` : "<p>设备选型使用人工勘查和排班记录。示例不含医疗或厂商性能结论。</p>"}</section>
 <details open><summary>版本化资料库 · ${s.docs.filter((d) => d.domain === s.domain && d.active).length} 条生效</summary>
 ${s.docs.map((d, i) => (d.domain === s.domain ? `<div class="line"><div class="row">${pill(d.id + " · v" + d.version, d.active ? "" : "neutral")}<b>${esc(d.topic)}</b>${btn(d.active ? "停用" : "启用", "toggle(" + i + ")", "link push")}</div><small>${esc(d.source)} · ${esc(d.text)}</small></div>` : "")).join("")}</details>
 <details><summary>＋ 补充资料条款</summary><div class="stack"><label>类别<select id="topic">${opt(options)}</select></label><label>资料来源<input id="src"></label><label>版本<input id="ver"></label><label>条款原文<textarea id="doc"></textarea></label>${btn("加入资料库", "add()")}</div></details></div></div>`;
}
function importCloud() {
  loadJson((j) => {
    if (
      j.type !== "azure-v1" ||
      !Array.isArray(j.events) ||
      !j.events.length ||
      !j.events.every((t) =>
        ["name", "state", "detail"].every((k) => typeof t[k] === "string"),
      )
    )
      throw Error();
    bind("cloud", j.events);
    run();
  });
}
function hitCard(r) {
  const ds = E.retrieve(r, s.docs, s.domain);
  return `<article><div class="row">${pill(r.id)}<b>${esc(r.topic)}</b>${r.vague ? pill("表述不清", "warn") : ""}${r.conflict ? pill("疑似冲突 · 待裁决", "bad") : ""}</div><p class="note">${esc(r.raw)}</p>
 ${ds.map((d) => `<div class="line"><small>${esc(d.id + " " + d.source + " · v" + d.version)}　匹配分 ${d.score}</small><p>${esc(d.text)}</p></div>`).join("") || pill("无匹配证据，请补资料", "bad")}
 <small>建议追问　${esc(r.ask)}</small></article>`;
}
function retry() {
  s.approved = "";
  s.handoff = "";
  s.tools.push(...E.tools(s.policy, s.cloud));
  render();
  toast("已追加本次模拟查询记录");
}
function getAdvice() {
  save("request.json", {
    type: "request-1",
    rows: s.rows.map((r) => ({
      id: r.id,
      raw: r.raw,
      docs: E.retrieve(r, s.docs, s.domain).map(({ id, text }) => ({
        id,
        text,
      })),
    })),
  });
}
function readAdvice() {
  loadJson((j) => {
    const expected = s.rows.map((r) => ({
      id: r.id,
      raw: r.raw,
      docs: E.retrieve(r, s.docs, s.domain).map(({ id, text }) => ({
        id,
        text,
      })),
    }));
    if (
      j.type !== "advice-1" ||
      JSON.stringify(j.rows) !== JSON.stringify(expected) ||
      typeof j.answer !== "string"
    )
      throw Error();
    s.advice = j.answer;
    s.approved = "";
    render();
  });
}
function evidence() {
  return `<div class="grid"><section class="stack"><div class="row between"><h2>需求与依据</h2>${btn("去人工核验 →", "go(2)", "primary")}</div><small>仅检索同场景、同类别的生效条款。匹配分表示词面相似度，多条不同内容需人工确认。</small>${s.rows.map(hitCard).join("")}</section>
 <div class="stack">${stats([
   [s.rows.length, "需求"],
   [s.rows.filter((r) => r.vague).length, "待澄清"],
   [s.rows.filter((r) => r.conflict).length, "疑似冲突"],
 ])}
 <section><h2>工具调用记录</h2>${s.tools.map((t) => `<div class="line"><div class="row between"><b>${esc(t.name)}</b>${pill(t.state, t.state === "完成" ? "" : "warn")}</div><small>${esc(t.detail)}</small></div>`).join("")}
 <div class="row">${!s.cloud && s.domain === "云平台" ? btn("再次模拟查询", "retry()") : ""}${btn("人工接管", "go(2)", "link")}</div></section>
 <details open><summary>可选 · 模型辅助拟稿</summary><small>默认本地模板。使用 rag_draft.py 处理已脱敏的 request.json 后导入建议。模型不能签核。</small><div class="row">${btn("导出检索包", "getAdvice()")}${btn("导入模型建议", "readAdvice()")}</div><pre>${esc(s.advice)}</pre></details></div></div>`;
}
function edit(i, k, v) {
  s.rows[i][k] = v;
  s.approved = "";
  $("res" + i).textContent = E.reason(s.rows[i]);
  $("sign").disabled = !E.ready(s);
  $("approval").textContent = "等待签核";
}
function sign() {
  if (!E.ready(s))
    return toast("每条需求均需依据、可验收条件、实测记录和判断。");
  s.approved = new Date().toISOString();
  navigate(3);
}
function check() {
  return `<div class="grid"><section class="stack"><h2>逐条核验 · ${esc(s.name)}</h2>${s.rows
    .map(
      (
        r,
        i,
      ) => `<article class="stack"><div class="row">${pill(r.id)}<b>${esc(r.topic)}</b><span id="res${i}" class="pill warn push">${esc(E.reason(r))}</span></div><p>${esc(r.raw)}</p>
 <label>选择依据<select onchange="edit(${i},'sourceId',this.value)"><option value="">待选，缺少时返回资料库补充</option>${E.retrieve(
   r,
   s.docs,
   s.domain,
 )
   .map(
     (d) =>
       `<option value="${esc(d.id)}" ${d.id === r.sourceId ? "selected" : ""}>${esc(d.id + " v" + d.version + " " + d.text)}</option>`,
   )
   .join("")}</select></label>
 ${r.vague ? `<label>客户确认的具体边界<input oninput="edit(${i},'clarified',this.value)" value="${esc(r.clarified)}"></label>` : ""}
 <label>验收条件<textarea rows="2" oninput="edit(${i},'standard',this.value)">${esc(r.standard)}</textarea></label>
 <label>实测结果、证据位置及裁决依据<textarea rows="2" placeholder="记录操作、观察结果和证据编号，不可把预期当作实测。" oninput="edit(${i},'note',this.value)">${esc(r.note)}</textarea></label>
 <label>人工判断<select onchange="edit(${i},'status',this.value)">${opt(["待核验", "通过", "未通过"], r.status)}</select></label></article>`,
    )
    .join("")}</section>
 <section class="stack"><h2>审核交接</h2><p class="info">资料只说明能力。缺少实测时保留草稿。工具超时请人工核查并注明替代证据。</p>${E.needsHandoff(s) ? `<label>人工接管记录（必填）<textarea oninput="s.handoff=this.value;s.approved='';$('sign').disabled=!E.ready(s);$('approval').textContent='等待签核'" placeholder="由谁核对、替代证据编号、仍未解决的事项">${esc(s.handoff)}</textarea></label>` : ""}<label>审核人<input value="${esc(s.reviewer)}" oninput="s.reviewer=this.value;s.approved='';$('sign').disabled=!E.ready(s);$('approval').textContent='等待签核'"></label><small id="approval">${esc(s.approved || "等待签核")}</small><button id="sign" class="primary" onclick="sign()" ${E.ready(s) ? "" : "disabled"}>确认审核并生成报告</button>${btn("预览草稿", "go(3)")}<small>允许签署有失败项的报告。签核只标记已复核，不代表验收通过。</small></section></div>`;
}
function delivery() {
  return `<section class="stack"><div class="row no-print">${btn("← 返回核验", "go(2)")}${btn("打印 / PDF", "window.print()", "push")}${btn("导出 Markdown", "save('poc-report.md',E.report(s))", "primary")}</div><pre>${esc(E.report(s))}</pre></section>`;
}
function render() {
  $("mode").textContent =
    (s.cloud ? "AZURE 快照" : "本地演练") + "   /   " + s.name;
  $("actions").innerHTML =
    `<select aria-label="切换场景" onchange="if(this.value)swap(+this.value)"><option value="">切换场景 / 新建</option>${E.scenarios.map(([n], i) => `<option value="${i}">${n}</option>`).join("")}</select>`;
  frame([start, evidence, check, delivery][tab]());
}
render();
