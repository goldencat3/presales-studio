// 访谈流程摘要是内部笔记。对外工作簿只从当前版问题的白名单字段构建。
const Discovery = (() => {
  const guide = [
    ["trigger", "业务起点", "请回忆最近一笔真实业务。从谁提出什么请求开始，到什么结果才算结束？", "触发事件、服务对象、完成标志"],
    ["impact", "业务影响", "哪个步骤最难？每周发生几次？一次通常耗时多久，失败有什么后果？", "当前耗时、工作量、返工或损失"],
    ["goal", "预期收益", "如果本期只改善一个结果，您选哪个？希望从多少变成多少？", "关键指标、当前值、目标值和统计口径"],
    ["access", "权限与隐私", "哪些角色能看、能下载哪些资料？哪些信息不能离开贵方环境？", "允许和禁止的操作、脱敏、存放位置、保留期"],
    ["limits", "实施约束", "上线前必须对接哪些系统？有哪些部署、预算、时间或人员限制？", "接口、环境、资源、期限、明确排除项"],
    ["verify", "验收方法", "请举一个通过样例、一个必须判失败的反例。谁用什么数据做判断？", "环境、样本量、阈值、失败条件、验收角色、证据"],
    ["follow", "下一次讨论", "我把流程和待确认条件复述一遍，哪些理解需要纠正？还有哪些人需要参与？", "待补资料、负责角色、反馈时间与决策人"],
  ];
  const stepKeys = ["actor", "input", "work", "output", "exception"];
  const stepLabels = ["负责角色", "触发与输入", "用什么系统做什么", "输出交给谁", "遇到异常如何处理"];
  const clean = (v) => typeof v === "string" ? v.trim() : "";
  const oneLine = (v) => String(v ?? "").replace(/[\t\r\n]+/g, " ").trim();
  const max = 2000;
  const maxSteps = 40;
  const confirmed = (q) => q.state === "已确认" && !!(q.standard?.trim() && q.answer?.trim() && q.by?.trim());

  // 仅作本地辅助筛查，不尝试根据称谓猜测人名。自定义词只在当前表单使用。
  function redact(text, p = {}, words = "") {
    const common = /^(?:客户|客户方|模拟客户|项目|项目负责人|负责人|客户经理|销售|售前|企业|公司|甲方|乙方|管理员|客服|用户|测试|测试人员|匿名|待定|待分派|未填写|未命名|业务主管|客户名称)$/;
    const names = [clean(p.client), clean(p.owner)].filter(s => s.length >= 2 && !common.test(s));
    const extra = clean(words).slice(0, 1500).split(/[，,、；;\n]+/).map(clean).filter(Boolean);
    const terms = [...new Set([...names, ...extra])].sort((a, b) => b.length - a.length);
    let result = String(text ?? "")
      .replace(/\b(?:https?:\/\/|www\.)[^\s<>，。；、“”]+/gi, "【链接】")
      .replace(/(?<![a-z0-9_.%+-])[a-z0-9_.%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "【邮箱】")
      .replace(/(?:\b(?:Bearer|Basic)\s+|(?:API[ _-]?Key|token|密钥|口令|密码)\s*[=：:]\s*)[^\s，。；、]+/gi, "【凭据】")
      .replace(/\b(?:sk-|tvly-|ghp_|github_pat_)[a-zA-Z0-9_-]{8,}/g, "【凭据】")
      .replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, "【证件号】")
      .replace(/(?<!\d)(?:(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}|0\d{2,3}[- ]?\d{7,8})(?!\d)/g, "【电话】")
      .replace(/(?<!\d)\d{15,19}(?!\d)/g, "【长编号】")
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "【地址】");
    if (terms.length) {
      const escaped = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      result = result.replace(new RegExp(escaped.join("|"), "giu"), "【已隐去】");
    }
    return result;
  }

  function validate(p) {
    if (p.discovery === undefined) return;
    const obj = p.discovery;
    const record = (v, keys) => v && typeof v === "object" && !Array.isArray(v) &&
      Object.keys(v).every(k => keys.includes(k) && typeof v[k] === "string" && v[k].length <= max);
    if (!obj || obj.version !== 1 || Object.keys(obj).some(k => !["version", "notes", "steps"].includes(k)) ||
        !record(obj.notes, guide.map(r => r[0])) || !Array.isArray(obj.steps) || obj.steps.length > maxSteps ||
        obj.steps.some(s => !record(s, stepKeys))) throw Error("拜访记录格式有误，请检查流程步骤和摘要。");
  }

  function visitSheets(d = {}) {
    const steps = d.steps || [];
    return [
      { name: "拜访提纲", rows: [
        ["访谈主题", "建议这样问", "记录要点", "内部摘要（请勿外发）"],
        ["访谈授权", "是否同意记录摘要？可否录音？允许哪些人处理材料？", "未获授权不录音、不外发，记录时用角色代替姓名。", ""],
        ...guide.map(([key, topic, question, hint]) => [topic, question, hint, d.notes?.[key] || ""]),
      ] },
      { name: "业务流程", rows: [
        ["步骤", ...stepLabels],
        ...Array.from({length: Math.max(steps.length, 5)}, (_, i) =>
          [i+1, ...stepKeys.map(key => steps[i]?.[key] || "")]),
      ] },
    ];
  }

  function releaseForm(form) {
    // 关闭后销毁预览 DOM，释放临时反馈和自定义隐私词。
    $("#pop").addEventListener("close", () => form.replaceChildren(), {once:true});
  }

  function visit(p) {
    const d = p.discovery || {};
    const section = ([key, title, ask, hint]) =>
      '<div class="stack"><b>' + h(title) + '</b>' +
      opt(ask, key, d.notes?.[key], "area", 'maxlength="2000" placeholder="' + h(hint) + '"') + '</div>';
    modal("客户拜访提纲",
      note("先征得记录许可，再围绕一笔真实业务逐步追问。用角色代替姓名，只保存获准留存的摘要。") +
      row(btn("下载空白提纲", "discovery:blank", "", "download"),
          btn("导出当前笔记 · 内部使用", "discovery:notes", "link", "sheet")) +
      section(guide[0]) +
      '<div class="stack"><b>还原业务流程</b><p>当时谁先接到请求？他从哪拿到什么，再交给谁？如果资料不全，下一步怎么办？</p>' +
      '<div id="visitSteps" class="stack"></div>' +
      row(btn("添加流程步骤", "discovery:step", "light", "plus")) + '</div>' +
      guide.slice(1).map(section).join("") +
      note(Team.online ? "保存后团队工作区成员可读取，历史版本与备份中也会保留。请勿填写未授权资料。" :
        "笔记仅供内部跟进，不会自动发给模型或带入客户表。工作区和备份可能保留笔记。"),
      "保存内部摘要", () => {
        const next = collect();
        return change("更新拜访摘要和 " + next.steps.length + " 个流程步骤", target => {
          target.discovery = next;
        }, "meet");
      }, "wide");
    const form = $("#dialogform"), list = $("#visitSteps");
    releaseForm(form);
    let counter = 0;
    function add(values = {}) {
      if (list.children.length >= maxSteps) throw Error("每次最多记录 40 个步骤。");
      const id = counter++;
      const node = document.createElement("article");
      node.className = "stack";
      const field = i => opt(stepLabels[i], stepKeys[i] + id, values[stepKeys[i]], "text", 'maxlength="2000"');
      node.innerHTML = row("<b></b>", btn("移除", "discovery:removeStep", "link")) +
        columns(field(0), field(1)) + field(2) + columns(field(3), field(4));
      node.querySelector("button").onclick = () => { node.remove(); renumber(); };
      list.append(node);
      renumber();
    }
    function renumber() {
      Array.from(list.children).forEach((el, i) => el.querySelector("b").textContent = "步骤 " + (i + 1));
    }
    function collect() {
      if (proj() !== p) throw Error("项目已变化，请重新打开提纲。");
      const notes = Object.fromEntries(guide.map(([k]) => [k, clean(form.elements[k].value)]));
      const steps = Array.from(list.children, node => Object.fromEntries(
        Array.from(node.querySelectorAll("input"), (inp, i) => [stepKeys[i], clean(inp.value)])
      )).filter(s => Object.values(s).some(Boolean));
      const discovery = {version:1, notes, steps};
      validate({discovery});
      return discovery;
    }
    for (const step of d.steps?.length ? d.steps : [{}]) add(step);
    const handle = (key, fn) => {
      form.querySelector('[data-a="discovery:' + key + '"]').onclick = () => run(fn);
    };
    handle("step", () => {add(); list.lastElementChild?.querySelector("input").focus();});
    handle("blank", () => save("客户拜访提纲.xlsx", OfficeIO.xlsx(visitSheets())));
    handle("notes", () => save("业务流程与访谈摘要-内部.xlsx", OfficeIO.xlsx(visitSheets(collect()))));
  }

  // Excel 只用固定列。客户反馈和修订建议可改，其他列须和导出时一致。
  const feedbackHead = ["编号", "修订号", "待确认的问题", "拟定验收条件", "验证方法", "优先级",
    "客户反馈（请填写）", "建议的新标准（选填）", "回填校验码（请保留）"];
  const approvedHead = ["编号", "修订号", "已确认的问题", "验收条件", "验证方法", "优先级", "确认范围"];
  function clientRows(p, final, words = "") {
    return p.questions.filter(q => confirmed(q) === final).map(q => {
      const scrub = value => redact(oneLine(value), p, words);
      return [q.id, q.revision || 1, scrub(q.question), scrub(q.standard) || "待讨论",
        scrub(q.method) || "待约定", q.priority === "建议" ? "建议" : "必须"];
    });
  }

  // 校验码仅用于检测错填、串项目和覆盖旧版本，不证明来源，也不代替客户确认。
  function checkCode(p, row) {
    const content = JSON.stringify([p.id, !!p.demo, ...row.slice(0, 6).map(oneLine)]);
    let sum = 0xcbf29ce484222325n;
    for (let i = 0; i < content.length; i++)
      sum = BigInt.asUintN(64, (sum ^ BigInt(content.charCodeAt(i))) * 0x100000001b3n);
    return (p.demo ? "演练-" : "FB1-") + sum.toString(16).padStart(16, "0");
  }

  function clientSheet(p, final, rows) {
    if (!rows.length) throw Error("请勾选至少一条需求。");
    const head = [...(final ? approvedHead : feedbackHead)];
    if (p.demo) head[0] = "编号（合成演练）";
    return {
      name: final ? "需求验收表" : "需求澄清表",
      rows: [head, ...rows.map(row => final
        ? [...row, "标准已确认，实际效果待验证"]
        : [...row, "", "", checkCode(p, row)])],
    };
  }

  function clientPreview(p, final) {
    const rows = clientRows(p, final);
    if (!rows.length) throw Error(final ? "请先核对反馈并确认至少一项验收条件。" : "没有需要澄清的记录，请先整理纪要或新增问题。");
    const name = final ? "客户版需求验收表" : "客户版需求澄清表";
    const summary = final
      ? "只列已确认的条件。请与客户核对范围和方法，实际达标情况由 PoC 验证。"
      : "只列尚未确认的需求。请客户在 G 列填写反馈，H 列可建议新标准，保留其他列后回传原工作簿。";
    modal(name,
      note(summary) + '<small>不导出原话、确认人、内部追问或来源栏。自动遮盖客户名称、项目负责人及部分联系方式。请逐条检查草稿中引用的原文、保密内容和指标数值。</small>' +
      opt("还需要隐去的姓名、公司或术语（用逗号分隔）", "mask", "", "text", 'autocomplete="off" maxlength="1500"') +
      row(btn("全选", "discovery:all", "link"), btn("清空", "discovery:none", "link"), '<small id="outCount" role="status"></small>') +
      '<div class="scope-list">' + rows.map((r,i) =>
        '<label class="accept"><input type="checkbox" name="send' + i + '" checked><span>' +
        '<b></b><small></small><small></small></span></label>').join("") + '</div>',
      "下载客户版 Excel", () => {
        if (proj() !== p) throw Error("项目已变更，请重新选择导出范围。");
        const current = clientRows(p, final, form.elements.mask.value).filter((r,i) => form.elements["send"+i].checked);
        const sheet = clientSheet(p, final, current);
        save(name + (p.demo ? "-合成演练" : "") + ".xlsx", OfficeIO.xlsx([sheet]));
        closeModal();
      }, "wide");
    const form = $("#dialogform");
    releaseForm(form);
    function stat() {
      const n = form.querySelectorAll('input[type="checkbox"]:checked').length;
      $("#outCount").textContent = "已选 " + n + " / " + rows.length + " 项";
      form.querySelector('[type="submit"]').disabled = !n;
    }
    function refresh() {
      const fields = form.querySelectorAll(".scope-list span");
      clientRows(p, final, form.elements.mask.value).forEach(([id,rev,q,standard,method,priority],i) => {
        const [a,b,c] = fields[i].children;
        a.textContent = id + " · 第 " + rev + " 版 · " + priority + "　" + q;
        b.textContent = "验收条件　" + standard;
        c.textContent = "验证方法　" + method;
      });
    }
    form.elements.mask.oninput = refresh;
    form.onchange = stat;
    for (const key of ["all","none"]) {
      form.querySelector('[data-a="discovery:' + key + '"]').onclick = () => {
        rows.forEach((_, i) => form.elements["send"+i].checked = key === "all");
        stat();
      };
    }
    refresh();
    stat();
  }

  function parseFeedback(p, text) {
    const [head, ...lines] = text.replace(/\r\n?/g,"\n").split("\n");
    const expected = [...feedbackHead];
    if (p.demo) expected[0] = "编号（合成演练）";
    if (head !== expected.join("\t") || !lines.length)
      throw Error("请选择本项目导出的需求澄清表，保留所有列和原来的表头。");
    const questions = new Map(p.questions.map(q => [q.id,q]));
    const updates = [], seen = new Set();
    for (const line of lines) {
      const fields = line.split("\t");
      if (fields.length !== feedbackHead.length) throw Error("只导入完整的澄清表，请勿合并工作表或增删列。");
      const [id, rev,,,,, answer, proposed, token] = fields;
      const q = questions.get(id);
      if (!q || seen.has(id)) throw Error("反馈中的需求编号重复或不属于当前项目。");
      seen.add(id);
      if (checkCode(p, fields) !== token) throw Error(id + " 的项目或只读字段不符。请只填写 G、H 两列。");
      if (!clean(answer) && !clean(proposed)) continue;
      if ((q.revision || 1) !== +rev || confirmed(q))
        throw Error(id + " 版本或确认状态已变更，请重新导出澄清表。");
      if (!clean(answer)) throw Error(id + " 请先在 G 列填写客户反馈。");
      if (answer.length > max || proposed.length > max)
        throw Error(id + " 的反馈或建议超过 2000 字，请先整理摘要。");
      updates.push({id, rev:+rev, answer:redact(clean(answer),p), proposed:redact(clean(proposed),p)});
    }
    if (!updates.length) throw Error("未找到客户反馈，请在 G 列直接填写文字，保留原表结构。");
    return updates;
  }

  function reviewFeedback(p, text) {
    if (proj() !== p) throw Error("项目已变化，请重新导入。");
    const items = parseFeedback(p, text);
    modal("核对客户反馈",
      note("请核对来源、删除敏感信息。只更新勾选项，建议的新标准需另行勾选。保存后仍为「需追问」，须在访谈清单中记录客户确认。") +
      items.map((u,i) => {
        const q = p.questions.find(t => t.id === u.id);
        return '<article class="stack"><label class="accept"><input type="checkbox" name="take' + i +
          '" checked><b>' + h(u.id + "　" + q.question) + '</b></label>' +
          opt("客户反馈 · 可删去敏感内容", "answer" + i, u.answer, "area", 'maxlength="2000"') +
          '<small>当前验收条件　' + h(q.standard || "待讨论") + '</small>' +
          (u.proposed ? opt("客户建议的新标准", "proposed"+i, u.proposed, "area", 'maxlength="2000"') +
            '<label class="accept"><input type="checkbox" name="use' + i + '">用上述建议替换当前草稿</label>' : "") +
          '</article>';
      }).join(""), "更新待确认清单", v => {
        if (proj() !== p) throw Error("项目已变化，请重新导入。");
        const changes = items.filter((_, i) => v["take"+i]);
        if (!changes.length) throw Error("请至少选择一项反馈。");
        return change("核对客户反馈 " + changes.length + " 项", d => {
          items.forEach((u, i) => {
            if (!v["take"+i]) return;
            const pos = d.questions.findIndex(q => q.id === u.id);
            const old = d.questions[pos];
            if (!old || (old.revision || 1) !== u.rev || confirmed(old))
              throw Error(u.id + " 已变更，请核对最新版。");
            const answer = clean(v["answer"+i]);
            const standard = v["use"+i] ? clean(v["proposed"+i]) : old.standard;
            if (!answer || (v["use"+i] && !standard)) throw Error(u.id + " 的反馈或勾选的建议不能为空。");
            d.questions[pos] = Field.reviseQuestion(old, {...old, answer, standard, state:"需追问", by:""});
          });
        }, "meet");
      }, "wide");
    releaseForm($("#dialogform"));
  }

  function panelView(p) {
    const ready = p.questions.filter(confirmed).length;
    const left = p.questions.length - ready;
    const step = (n, title, help, buttons) =>
      '<article class="stack"><b>' + n + '　' + title + '</b><small>' + h(help) + '</small><div style="margin-top:auto">' + row(...buttons) + '</div></article>';
    return '<section class="stats" aria-label="客户访谈流程">' +
      step("01","拜访准备", p.discovery ? "已记录 " + p.discovery.steps.length + " 个流程步骤，可继续补充。" : "从一笔实际业务问起，记下角色、流程和例外。",
        [btn("拜访提纲","discovery:visit","light","clipboard-list")]) +
      step("02","整理纪要", p.noExternal ? "项目已限制外发，仅在本地分句。可在资料隐私调整。" :
        "上传纪要或粘贴文字。可先脱敏，再生成验收草稿。",
        [btn("整理访谈纪要","interview:open","primary","file-input")]) +
      step("03","二次澄清", left + " 项待确认。发给客户补充，再导回反馈。",
        [btn("导出澄清表","discovery:clarify","light"),btn("导入反馈","discovery:feedback","link")]) +
      step("04","确认标准", ready + " 项已确认。点击下方问题填写确认记录，再导出验收表。",
        [btn("客户版验收表","discovery:approved","light","sheet")]) +
      '</section>';
  }

  function action(p, cmd) {
    if (cmd === "visit") return visit(p);
    if (cmd === "clarify" || cmd === "approved") return clientPreview(p, cmd === "approved");
    if (cmd === "feedback") return pick(".xlsx", (text, name) => {
      if (!/\.xlsx$/i.test(name)) throw Error("请选择原始 Excel 澄清表。");
      return reviewFeedback(p, text);
    });
  }
  return Object.freeze({panel:panelView,action,validate,redact,visitSheets,clientRows,clientSheet,parseFeedback});
})();
if (typeof module !== "undefined") module.exports = Discovery;
