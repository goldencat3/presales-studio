// 报告范围只影响当前预览和客户版文件。更新项目后，旧草稿不沿用到新结果。
const ReportUI = (() => {
  const sessions = new WeakMap();
  function scope(p) {
    const state = sessions.get(p);
    const rows = state?.selection ? p.rows.filter(r => state.selection.has(r)) : p.rows;
    const partial = rows.length < p.rows.length;
    const aiSummary = state?.aiSummary || "";
    return {
      name:p.name, client:p.client, owner:p.owner, demo:!!p.demo, rows,
      partial, scopeLabel:partial ? "仅选定 " + rows.length + " / " + p.rows.length + " 项" : "全部 " + rows.length + " 项",
      aiSummary, sign: partial || aiSummary ? null : p.sign,
    };
  }

  function select(p) {
    const selected = new Set(scope(p).rows);
    modal("选择报告中的需求",
      '<p>可单选或多选。系统只用勾选项的当前结果生成预览、PDF、PPT 和网页版报告。</p>' +
      row(btn("全选","report:all","light"), btn("仅必须项","report:must"), btn("清空","report:none"),
        '<small id="pickedCount" role="status"></small>') +
      '<div class="scope-list">' + p.rows.map((r,i) =>
        `<label class="accept"><input type="checkbox" name="req${i}" ${selected.has(r) ? "checked" : ""}><span><b>${h(r.key)}　${h(r.title)}</b><small>${h(r.priority)} · ${h(r.type)} · 当前第 ${h(r.ver)} 版</small></span>${chip(Bridge.status(r),Bridge.status(r)==="通过" ? "green" : "amber")}</label>`
      ).join("") + '</div>' + (scope(p).aiSummary ? note("更换范围后需重新撰写报告摘要。") : ""),
      "更新预览", v => {
        const rows = p.rows.filter((r,i) => v["req"+i]);
        if (!rows.length) throw Error("请至少选择一项要验证的需求。");
        if (rows.length !== selected.size || rows.some(r=>!selected.has(r)))
          sessions.set(p,{selection:rows.length === p.rows.length ? null : new Set(rows)});
        closeModal();
        render();
      });
    const form = $("#dialogform");
    const refresh = () => {
      const count = form.querySelectorAll('input[type=checkbox]:checked').length;
      $("#pickedCount").textContent = "已选 " + count + " 项";
      form.querySelector("[type=submit]").disabled = !count;
    };
    form.onchange = refresh;
    for (const key of ["all","must","none"]) {
      form.querySelector('[data-a="report:' + key + '"]').onclick = () => {
        p.rows.forEach((r,i) => form.elements["req"+i].checked =
          key === "all" || key === "must" && r.priority === "必须");
        refresh();
      };
    }
    refresh();
  }
  function inputText(doc) {
    return [doc.scopeLabel + "。本次判定为「" + Delivery.conclusion(doc) + "」。" +
      (doc.partial ? "只分析选定需求，不推断整个项目。" : "") +
      (doc.demo ? "合成演练。" : ""),
      ...doc.rows.map(r => {
        const status = Bridge.status(r);
        const run = status === "待澄清" ? null : r.runs.findLast(t=>t.ver === r.ver);
        return [r.key, Briefing.safe(r.title), r.priority, status, Delivery.verdict(r),
          "条件 " + Briefing.safe(r.standard), Bridge.extraThreshold(r),
          run ? Delivery.measurement(run) : "没有可采信的实测值"].filter(Boolean).join("　");
      }),
    ].join("\n");
  }
  function review(p, text) {
    const doc = scope(p);
    modal("核对报告摘要",
      note(doc.scopeLabel + " · " + Delivery.conclusion(doc) + "。下方文字只作说明，不能更改判定。请核对数字与结论后采用。") +
      opt("AI 草稿 · 最多 480 字", "reportText", text, "area", 'style="min-height:200px" maxlength="480"') +
      "<small>只用于本次预览和客户版文件。刷新、改动项目或调整范围后清空，原复核不适用于新增摘要。</small>" +
      (doc.aiSummary ? btn("移除摘要", "report:remove", "link") : ""),
      "采用摘要", v => {
        if (!v.reportText || v.reportText.length > 480) throw Error("请将摘要整理至 1 到 480 字。");
        if (Briefing.safe(v.reportText) === "内容已隐藏") throw Error("请去除摘要中的链接、内部路径或敏感字段。");
        sessions.set(p,{...sessions.get(p),aiSummary:v.reportText});
        closeModal();
        render();
      });
  }
  function view(p) {
    const doc = scope(p), count = doc.rows.length;
    const head = base("PoC 验证报告",
      "选择需要验证的需求，核对结果后导出客户版文件。",
      count ? row(btn("下载 PPT", "briefing", "", "download"),
        btn("下载 PDF", "report:pdf", "primary", "download")) : "");
    if (!count) return head + panel("还没有可验证的需求",
      '<div class="pad stack"><p>先录入客户要求，写清楚怎样算通过。</p>' +
      row(btn("设置验收标准","go:req","primary","clipboard-list"),btn("导入交接单","handoff")) + '</div>');
    const focus = doc.partial ? "仅反映所选条件，不能据此确认整个项目通过" : "按当前版本最后一次验证判断";
    const controls = '<section class="panel pad no-print report-controls"><div><b>报告范围　' +
      h(doc.scopeLabel) + '</b><small>' + h(focus) + '</small></div>' +
      row(btn("选择需求","report:scope","light","clipboard-list"),
        btn(doc.aiSummary ? "编辑摘要" : "AI 起草摘要",doc.aiSummary ? "report:edit" : "report:ai","","sparkles")) + '</section>';
    const status = p.sign ? "已复核 · " + p.sign.name + " · " + fmt(p.sign.at) : "待复核";
    const internal = '<section class="panel pad no-print stack">' +
      row("<b>全项目记录</b>", chip(status,p.sign?"green":"gray"), btn("人工复核","sign","link","check-check")) +
      '<small>以下文件包含全部需求、原始记录及证据位置，仅供内部核查，不随上方选择变化。</small>' +
      row(btn("内部工作簿","book","","sheet"),btn("完整记录 Markdown","md","","download")) +
      '<details><summary>查看全部记录</summary><pre>' + h(Bridge.report(p)) + '</pre></details></section>';
    return head + controls + Delivery.preview(doc) +
      '<div class="row no-print">' + btn("下载网页版报告","validationReport","","file-check-2") +
      btn("打印报告","print","","printer") + "<small>外发前请核对姓名、环境、观察和整改说明。可复制文字的版本请使用网页版。</small></div>" + internal;
  }

  async function act(p, cmd) {
    const doc = scope(p);
    if (!doc.rows.length) throw Error("请先在「验收标准」中添加需求。");
    const short = doc.rows.length === 1 ? Briefing.safe(doc.rows[0].key) : doc.rows.length + "项";
    const name = Briefing.safe(doc.name).slice(0,60) + "-PoC验证报告-" + (doc.partial ? "选定" : "全部") + short;
    if (cmd === "scope") return select(p);
    if (cmd === "ai") return ModelUI.compose({title:"用所选测试结果起草摘要",task:"poc",
      text:inputText(doc),done:reply=>review(p,reply)});
    if (cmd === "edit") return review(p,doc.aiSummary);
    if (cmd === "remove") {
      sessions.set(p,{...sessions.get(p),aiSummary:""});
      closeModal();
      return render();
    }
    if (cmd === "briefing") return save(name + ".pptx", Briefing.pptx(doc));
    if (cmd === "validationReport") return save(name + ".html", Delivery.file(doc));
    if (cmd === "pdf") {
      const button = $('main [data-a="report:pdf"]');
      if (button.disabled) return;
      button.disabled = true;
      button.setAttribute("aria-busy","true");
      const original = button.innerHTML;
      button.textContent = "正在生成 PDF…";
      try {
        const blob = await ReportPDF.file(doc);
        if (button.isConnected && p===proj()) save(name + ".pdf", blob);
        else toast("报告已切换，请按当前范围重新导出。");
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.innerHTML = original;
      }
    }
  }
  return Object.freeze({view,act,scope,inputText});
})();
