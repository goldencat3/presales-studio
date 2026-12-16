// 客户版只列当前版本，内部证据通过需求编号、版本和轮次查回。
const Delivery = (() => {
  const clean = (s, fallback = "待补充") => h(Briefing.safe(s, fallback));
  const percent = (n) => Number.isFinite(n) ? Number(n.toFixed(4)) + "%" : "—";
  const css = `
  .poc-doc{color:#173147;line-height:1.7;font-size:14px;overflow-wrap:anywhere;background:white;border-radius:12px;padding:clamp(16px,3vw,42px);border:1px solid #dae5ed}
  .poc-doc h2,.poc-doc h3,.poc-doc p{margin:0;color:inherit}
  .poc-doc h2{font-size:clamp(21px,2.5vw,30px);font-weight:700;line-height:1.35;margin:8px 0 12px}
  .poc-doc h3{margin:26px 0 8px;font-size:17px}
  .poc-doc .doc-meta{font-size:13px;color:#52697c}
  .poc-doc .doc-tag{color:#006f65;font-weight:700}
  .poc-doc .doc-summary{background:#eef7f6;border-left:4px solid #118778;padding:14px 17px;margin-top:19px}
  .poc-doc .doc-summary b{font-size:18px}
  .poc-doc .doc-row{display:grid;grid-template-columns:minmax(150px,25%) 1fr 92px;gap:18px;padding:14px 0;border-top:1px solid #dce5ed;align-items:start}
  .poc-doc .doc-row strong{color:#086557;font-size:14px;text-align:right}
  .poc-doc .doc-row strong.doc-open{color:#914217}
  .poc-doc .doc-muted{border-top:1px solid #dce5ed;padding:14px 0;margin-top:18px}
  @media(max-width:740px){.poc-doc .doc-row{grid-template-columns:1fr auto;gap:8px}.poc-doc .doc-row>div:nth-child(2){grid-column:1/-1;grid-row:2}}
  @media print{.poc-doc{font-size:10.5pt;padding:0;border:0}.poc-doc .doc-row{break-inside:avoid;display:grid;grid-template-columns:25% 1fr 65px}.poc-doc .doc-row>div:nth-child(2){grid-column:auto;grid-row:auto}.poc-doc h3{break-after:avoid}.poc-doc .doc-summary{break-inside:avoid}}
  `;
  function localDate(v) {
    if (!v) return "";
    const date = new Date(v);
    if (!Number.isFinite(date.getTime())) return "";
    return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0,10);
  }
  const verdict = r => ({
    "通过":"可行", "未通过":"未达标", "待核查":"证据不足",
    "待验证":"待验证", "待澄清":"待确认",
  })[Bridge.status(r)] || "待验证";
  function conclusion(p) {
    const d = Bridge.decision(p);
    if ((!p.partial && !p.solution) || !p.rows.length) return d.headline;
    const scope = p.partial ? "所选需求" : "本版方案";
    if (!d.open.length) return scope + "已验证可行";
    if (d.open.some(r=>Bridge.status(r)==="未通过")) return scope + "尚未全部达标";
    return scope + "仍需验证";
  }
  function measurement(t) {
    const m = t.result, k = t.ranking;
    if (m) return "实测 " + m.n + " 条，P95 " + (m.p95 ?? "—") + " ms，失败 " + m.failed + " 条，错误率 " + percent(m.errorPct) + "。";
    if (k) return "实测 " + k.n + " 题，前 " + k.limits.k + " 条内命中 " + k.hits + " 题，命中率 " + percent(k.hitPct) + "，越权 " + k.leaks + " 题。";
    return "实测　" + Briefing.safe(t.observed, "未填写观察记录");
  }
  function body(p) {
    const d = Bridge.decision(p), state = p.demo ? "合成演练 · 不用于客户签收" :
      p.sign ? "已完成内部复核 · 待客户签收" : "草稿 · 待内部复核与客户签收";
    const rows = p.rows.map(r => {
      const status = Bridge.status(r), extra = Bridge.extraThreshold(r);
      const t = status === "待澄清" ? null : r.runs.findLast(x => x.ver === r.ver);
      const ref = t ? " · 第 " + (r.runs.indexOf(t) + 1) + " 轮" : "";
      const detail = t ? measurement(t) : status === "待澄清" ? "需先与客户确认条件，暂不采用已有结果。" : "本版本尚未执行。";
      const item = Bridge.planItem(p, r);
      const next = status === "通过" ? "" : '<p class="doc-meta">下一步　' +
        clean(r.plan, ({"待澄清":"核对标准并请客户确认。","待核查":"补齐样本或证据。","未通过":"安排整改并按本版条件复测。"})[status] || "按约定方法执行测试。") +
        '　' + clean(r.owner, "待分派") + ' · ' + clean(r.due, "待排期") + '</p>';
      return `<div class="doc-row">
        <div><div class="doc-meta">${clean(r.key)} · v${h(r.ver)}${ref}</div><b>${clean(r.title)}</b><p class="doc-meta">${clean(r.priority)} · ${clean(r.type)}</p></div>
        <div>${item ? '<p>实施方式　' + clean(item.approach) + '</p>' : ""}
        ${p.solution ? '<p>验证方法　' + h(Briefing.method(r)) + '</p>' : ""}
        <p>验收条件　${clean(r.standard, "验收条件待确认")}</p>
        ${!extra ? "" : '<p class="doc-meta">判定标准　' + clean(extra) + '</p>'}
        <p>${h(detail)}</p>${t ? '<p class="doc-meta">环境　' + clean(t.env, "未注明") + '　' + localDate(t.at) + '</p>' : ""}${next}</div>
        <strong class="${status === "通过" ? "" : "doc-open"}">${h(verdict(r))}</strong></div>`;
    }).join("");
    const count = p.rows.length;
    const components = Briefing.products(p);
    return `<section class="poc-doc"><div class="doc-tag">PoC 验证报告　 /　 ${state}</div>
      <h2>${clean(p.name)}</h2><p class="doc-meta">${clean(p.client)}　·　项目负责人 ${clean(p.owner)}　·　${h(day())}</p>
      ${p.solution ? '<p><b>' + h(Briefing.solutionTitle(p)) + '</b></p>' : ""}
      ${components ? '<p class="doc-meta">产品与服务　' + h(components) + '</p>' : ""}
      <div class="doc-summary"><b>${h(conclusion(p))}</b><p>${clean(p.scopeLabel,"全部 " + count + " 项")}，已通过 ${d.passed} 项。${Bridge.remaining(d)}${p.partial ? "本次结论仅适用于所选需求，不代表整个项目。" : ""}</p></div>
      ${p.aiSummary ? '<h3>验证摘要</h3><p>' + clean(p.aiSummary) + '</p><small class="doc-meta">AI 辅助整理，经编写人选用</small>' : ""}
      <h3>逐项可行性判断</h3>
      ${rows || "<p>请先确定本次范围。</p>"}
      <div class="doc-meta doc-muted">结论仅适用于列出的范围与环境，条件变更后应重新验证。${p.rows.some(r => r.type === "检索") ? "搜索测试只验证返回的文档，回答内容和引用权限需另测。" : ""}内部复核不代表客户签收。</div></section>`;
  }
  function preview(p) {
    const slides = Briefing.slides(p);
    const pages = slides.map((s,i) =>
      `<details><summary>第 ${i+1} 页　${h(s.title)}</summary><p>${h(s.subtitle)}</p>${s.lines.map(line => "<p>" + h(line) + "</p>").join("")}</details>`).join("");
    return '<style>' + css + '</style>' + body(p) +
      '<details class="panel pad no-print"><summary>查看 PPT 提纲 · ' + slides.length +
      ' 页</summary><div class="stack">' + pages + '</div></details>';
  }
  function file(p) {
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${clean(p.name)} · PoC 验证报告</title><style>body{font:15px "PingFang SC","Microsoft YaHei",sans-serif;background:#edf2f7;margin:3% auto;width:94%;max-width:1024px}@media print{body{margin:auto;width:100%;background:white}}${css}</style></head><body>${body(p)}</body></html>`;
    return new Blob([html], {type:"text/html;charset=utf-8"});
  }
  return Object.freeze({ preview, body, file, verdict, conclusion, measurement });
})();
