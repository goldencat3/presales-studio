// 访谈原始材料只在当前弹窗中使用。用户逐条核对后，只保存勾选的待追问记录。
const InterviewUI = (() => {
  const limit = 50000;
  const configs = new WeakMap();
  const audioLimit = 24 * 1024 * 1024;
  const online = () => typeof InterviewService !== "undefined" && InterviewService.available();
  const active = (form, p) => form.isConnected && $("#pop").open && proj() === p;
  const clean = (s) => typeof s === "string" ? s.trim() : "";
  const draftText = (s) => {
    const text = clean(s).replace(/\r\n?/g, "\n");
    if (!text) throw Error("请导入纪要、粘贴客户原话或先转写录音。");
    if (text.length > limit) throw Error("访谈正文最多 5 万字，请按议题拆分。");
    return text;
  };

  // 本地模式按标点切分并提供核对提纲。数值、范围和授权均由用户核实。
  const rules = [
    [/权限|隔离|代理商|越权|不得查看|不能看|折扣|保密/,
      "哪些角色可看哪些内容？", "逐角色核对允许和禁止访问的资料，记录越权情况。",
      "用获授权的不同角色测试账号分别检索，核对回复及引用链接。",
      "请明确授权清单、撤权生效时间和例外情况。"],
    [/并发|延迟|耗时|速度|响应|P9[059]|毫秒|秒内|秒以内/i,
      "在哪种负载下验收响应表现？", "按约定操作核对耗时、失败率与有效样本量。",
      "在测试环境按约定负载执行，导出逐请求耗时与成功标记。",
      "请确认并发、统计窗口、分位数和允许的错误率。"],
    [/命中|检索|搜索|召回|故障码|知识库|查到|找到/,
      "什么结果才算查对？", "按客户原话核对目标资料的排名和命中比例。",
      "固定题库、标准答案和禁用资料，记录每题按顺序返回的文档编号。",
      "请确认题库范围、前几位算命中，以及最低命中率。"],
    [/迁移|上传|导入|同步|手册|文档/,
      "哪些资料需要迁移或更新？", "对比导入前后的数量、内容与版本，记录差异。",
      "抽取不同类型和大小的文件，核对首尾内容、更新及失败重试。",
      "请确认文件格式、最大体积、更新频率和允许的误差。"],
    [/停机|恢复|可用性|中断/,
      "业务中断后多久需要恢复？", "核对服务恢复时长和恢复后的数据完整性。",
      "在授权测试环境演练中断恢复，记录起止时间并抽查数据。",
      "请确认可接受的中断时间和数据损失范围。"],
    [/预算|成本|费用|价格|报价/,
      "预算涵盖哪些交付和使用成本？", "按客户约定周期核对建设、用量与维护成本。",
      "对照报价及用量假设逐项复算，单列未包含的费用。",
      "请确认预算上限、使用周期、业务量及含税范围。"],
    [/培训|上手/,
      "需要培训哪些人，怎样算学会？", "按培训对象核对实际完成业务任务的情况。",
      "让参训人员独立完成约定操作，记录成功情况和人工协助。",
      "请确认培训范围、任务清单和合格标准。"],
  ];

  // 只提取单个有明确比较关系的指标，不把当前表现或多个数字猜成目标。
  function localStandard(quote, rule, fallback) {
    if (/目前|当前|现状|原先|之前|原来|过去|以前|曾经|实测|已经|是否|无法|不能在|不能保证|[?？]/.test(quote))
      return fallback;
    if (rule === rules[1] && /查询|响应|检索|返回|耗时|延迟/.test(quote)) {
      const times = quote.match(/(?<![\d.])\d+(?:\.\d+)?\s*(?:毫秒|秒|ms)/gi);
      const target = quote.match(/(?:(?:不超过|小于等于|小于|低于|≤|<)\s*\d+(?:\.\d+)?\s*(?:毫秒|秒|ms)|(?<![\d.])\d+(?:\.\d+)?\s*(?:毫秒|秒|ms)\s*以?内)/i);
      if (target && times?.length === 1) {
        const percentile = quote.match(/\bP(?:90|95|99)\b/i)?.[0] || "";
        const limit = /^\d/.test(target[0]) ? "在 " + target[0] : target[0];
        return "在约定负载下，" + percentile + "响应耗时" + limit + "。请补充统计窗口和样本量。";
      }
    }
    if (rule === rules[2] && quote.match(/[%％]/g)?.length === 1) {
      const target = quote.match(/(?:命中率|召回率)\s*(?:至少|不低于|高于|≥|>)\s*\d+(?:\.\d+)?\s*[%％]/);
      if (target) return "固定题库和标准答案，" + target[0] + "。请补充题量及每题取前几条结果。";
    }
    return fallback;
  }

  function splitLocal(text) {
    const pieces = draftText(text).split(/(?<=[。！？；!?;])|\n+|(?<=\.)\s+/u);
    const quotes = [...new Set(pieces.map(clean).filter((s) => /[\p{L}\p{N}]/u.test(s)))];
    return quotes.map((quote) => {
      const rule = rules.find(([pattern]) => pattern.test(quote));
      const [, question, standard, method, followup] = rule || [
        null, "这项要求在什么场景下适用？", "逐项核对实际表现与客户描述，记录差异。",
        "请客户提供代表性样例，在测试环境复现并留存观察记录。",
        "请确认适用对象、预期结果和可接受的偏差。",
      ];
      const priority = /必须|不得|严禁|禁止|不能|不允许|至少|不超过|不低于/.test(quote) ? "必须" : "建议";
      return { question, quote, standard:localStandard(quote,rule,standard), method, followup, priority };
    });
  }

  function selected(p, draft, rows, values) {
    const used = new Set(p.questions.map((q) => q.id));
    let serial = 1;
    const questions = [];
    for (let i = 0; i < rows.length; i++) {
      if (!values["accept" + i]) continue;
      const value = (k) => clean(values[k + i]);
      const answer = value("quote"), question = value("question");
      const standard = value("standard"), method = value("method");
      const priority = value("priority"), followup = value("followup");
      const prefix = "第 " + (i + 1) + " 条";
      if (!answer || !draft.text.includes(answer))
        throw Error(prefix + "的客户原话必须是纪要中连续的一段原文。");
      if (!question || !standard || !method || !["必须", "建议"].includes(priority))
        throw Error(prefix + "请补充问题、验收条件、验证方法和优先级。");
      let id;
      do { id = "Q" + String(serial++).padStart(2, "0"); } while (used.has(id));
      used.add(id);
      questions.push({
        id, question, answer, standard, method, followup, priority,
        state: "需追问", by: "", ref: draft.name, owner: p.owner,
        due: day(7), revision: 1, protocol: "manual",
      });
    }
    if (!questions.length) throw Error("请至少勾选一项需要跟进的需求。");
    return questions;
  }

  function landing() {
    return panel(
      "从访谈整理验收条件",
      '<div class="pad stack"><p>导入 Word、Excel、文本或粘贴客户原话，逐条核对验收条件、验证方法和待追问的问题。</p>' +
        row(btn("整理访谈纪要", "interview:open", "primary", "file-input"),
          chip(online() ? "可配置 AI 转写与整理" : "离线 · 本地分句", "gray")) +
      "</div>",
    );
  }

  // 共享弹窗关闭时不会销毁旧 DOM，主动释放正文、录音和密码输入。
  function clearOnClose(form) {
    $("#pop").addEventListener("close", () => form.replaceChildren(), { once: true });
  }

  function preview(p, draft, candidates, ai) {
    if (!Array.isArray(candidates)) throw Error("未收到可复核的需求，请检查原文或改用本地分句。");
    const valid = candidates.filter((c) => clean(c?.quote) && draft.text.includes(clean(c.quote)));
    if (!valid.length) throw Error("没有可定位到原文的需求，请核对纪要或改用本地分句。");
    const rows = valid.slice(0, 100);
    const answers = new Set(p.questions.map((q) => q.answer).filter(Boolean));
    const cards = rows.map((r, i) => {
      const existing = answers.has(clean(r.quote));
      return `<article class="stack">
        <label class="accept"><input type="checkbox" name="accept${i}" ${existing ? "" : "checked"}>第 ${i + 1} 条　${existing ? "原话已在访谈中，请核对是否重复" : "加入待追问清单"}</label>
        ${opt("客户原话 · 须能在纪要中逐字找到", "quote" + i, clean(r.quote), "area")}
        ${columns(opt("要向客户确认的问题", "question" + i, clean(r.question)),
          opt("优先级", "priority" + i, r.priority === "必须" ? "必须" : "建议", ["必须", "建议"]))}
        ${columns(opt("拟定验收条件", "standard" + i, clean(r.standard), "area"),
          opt("验证方法", "method" + i, clean(r.method), "area"))}
        ${opt("待追问", "followup" + i, clean(r.followup))}
      </article>`;
    }).join("");
    modal(
      "核对需求验收表 · " + rows.length + " 条",
      row(chip(ai ? "AI 草稿" : "本地分句 · 规则草稿", "blue"), h(draft.name),
        btn("返回编辑纪要", "interview:back", "link")) +
        note("请核对说话人、原话、指标和单位。勾选的原话会保存到工作区，全部标为需追问。") +
        (valid.length !== candidates.length
          ? note((candidates.length - valid.length) + " 条候选未逐字命中原文，已剔除。", "amber") : "") +
        (rows.length < valid.length
          ? note("本次只展示前 100 条，余下 " + (valid.length - rows.length) + " 条请分段整理。", "amber") : "") +
        "<details><summary>对照本次纪要全文</summary><pre>" + h(draft.text) + "</pre></details>" + cards,
      "保存勾选的需求",
      (values) => {
        if (proj().id !== p.id) throw Error("项目已切换，请返回原项目。");
        const add = selected(p, draft, rows, values);
        return change("从访谈新增 " + add.length + " 项待追问需求",
          (next) => next.questions.push(...add), "meet");
      }, "wide",
    );
    const form = $("#dialogform");
    clearOnClose(form);
    form.querySelector('[data-a="interview:back"]').onclick = () => run(() => open(p, draft));
  }

  async function open(p, draft = {}) {
    const available = online();
    modal("整理访谈纪要",
      opt("纪要名称 · 随勾选项保存", "meetingName", draft.name || "客户访谈 · " + day()) +
        row(btn("选择 Word、Excel 或文本", "interview:document", "", "file-input"),
          chip("仅在本机读取文件", "gray")) +
        (available ? '<div class="stack"><label>录音 · MP3、M4A、WAV、WebM 或 MP4，最大 24 MiB' +
          '<input type="file" name="meetingAudio" accept=".mp3,.m4a,.wav,.webm,.mp4"></label>' +
          '<div id="meetingConfig" role="status">正在读取服务配置…</div></div>'
          : note(p.noExternal ? "本项目已限制外发，可在「资料隐私」调整。仍可使用本地分句。" : "当前为离线页面，可直接本地分句。AI 转写和整理需打开本机调研版。")) +
        opt("客户原话或纪要正文 · 可在发送前编辑，最多 5 万字", "meetingText", draft.text || "",
          "area", 'style="min-height:150px" placeholder="例如，客服查故障码要在 3 秒内返回。代理商不能看到内部折扣。"') +
        row('<div class="grow">' +
          opt("额外隐去的姓名、公司或术语（用逗号分隔）", "maskTerms", "", "text", 'maxlength="1500" autocomplete="off"') +
          '</div>', btn("本地脱敏", "interview:redact", "light")) +
        '<small id="maskStatus" role="status">可先遮盖名称、电话、邮箱等，再检查是否仍有敏感内容。只修改上方文字，不会处理录音。未经授权请勿上传给 AI。</small>' +
        '<small>工作区不另存整篇纪要或录音。勾选的原话、草稿和纪要名称会随工作区保存并可能进入备份、内部表格或交接单。</small>' +
        '<div id="meetingProgress" role="status" hidden></div>' +
        row('<div id="meetingAI"></div>', btn("本地分句 · 不联网", "interview:local", available ? "" : "primary")),
      "", null, "wide",
    );
    const form = $("#dialogform");
    clearOnClose(form);
    if (!available) return;
    let config;
    try {
      config = await InterviewService.config();
      if (typeof ModelUI !== "undefined" && ModelUI.available()) {
        const custom = await ModelUI.config();
        if (custom?.configured) configs.set(form,custom);
      }
    } catch {
      if (active(form, p)) $("#meetingConfig").innerHTML = note("未能读取 AI 配置，可继续本地分句。", "amber");
      return;
    }
    if (!active(form, p)) return;
    const selected = configs.get(form);
    if (selected) $("#meetingAI").innerHTML = btn("AI 生成需求验收表", "interview:generate", "primary", "sparkles") +
      "<small>正文将交给 " + h(ModelUI.label(selected)) + "，仅发送上方文字。</small>";
    if (!config.ready && !config.personal) {
      $("#meetingConfig").innerHTML = note("录音转写需管理员配置 OpenAI。可直接粘贴文字。");
      return;
    }
    $("#meetingConfig").innerHTML = (config.ready ? "" :
      opt(selected ? "录音转写专用 OpenAI Key · 仅处理文字可留空" : "本次使用的 OpenAI API Key · 关闭后清空", "meetingKey", "", "password",
        'autocomplete="off" spellcheck="false"')) +
      row(btn("AI 转写录音", "interview:transcribe", "", "sparkles"),
        "<small>发送录音前请取得参会者授权。转写后可先修改正文。</small>");
    if (!selected) $("#meetingAI").innerHTML = btn("AI 生成需求验收表", "interview:generate", "primary", "sparkles");
  }

  function append(form, name, content) {
    const text = form.elements.meetingText;
    const next = draftText([text.value.trim(), clean(content)].filter(Boolean).join("\n"));
    const title = form.elements.meetingName;
    if (!text.value.trim() && (!title.value.trim() || title.value === "客户访谈 · " + day()))
      title.value = name;
    text.value = next;
  }

  async function action(p, x) {
    if (x === "open") return open(p);
    if (x === "back") return;
    const form = $("#dialogform");
    if (!form?.elements.meetingText || form.dataset.busy) return;
    const fields = form.elements;
    $("#err").textContent = "";
    if (x === "document")
      return pick(".docx,.xlsx,.txt,.md,.csv,.tsv", (text, name) => {
        if (active(form, p) && !form.dataset.busy) append(form, name, draftText(text));
      });
    if (x === "redact") {
      const words = clean(fields.maskTerms.value);
      const scrub = v => Discovery.redact(v,p,words);
      draftText(fields.meetingText.value);
      fields.meetingText.value = scrub(fields.meetingText.value);
      fields.meetingName.value = scrub(fields.meetingName.value);
      fields.maskTerms.value = "";
      $("#maskStatus").textContent = "已在本地检查正文和名称。请人工核对人名、商业信息及关键数字，脱敏不会修改原文件或录音。";
      return;
    }
    const name = clean(fields.meetingName.value);
    if (x === "local" || x === "generate") {
      if (!name) throw Error("请填写纪要名称。");
      const text = draftText(fields.meetingText.value);
      if (x === "local") return preview(p, { name, text }, splitLocal(text), false);
    }
    if (!online() || !["generate", "transcribe"].includes(x)) return;
    const key = fields.meetingKey?.value.trim() || "";
    const selected = x === "generate" && configs.get(form);
    if (!selected && fields.meetingKey && !key) throw Error("请输入本次使用的 OpenAI API Key，或使用本地分句。");
    const audio = x === "transcribe";
    const file = fields.meetingAudio.files[0];
    const text = fields.meetingText.value.trim();
    if (audio) {
      if (!file || !/\.(mp3|m4a|wav|webm|mp4)$/i.test(file.name))
        throw Error("请选择 MP3、M4A、WAV、WebM 或 MP4 录音。");
      if (!file.size || file.size > audioLimit) throw Error("请选择非空且不超过 24 MiB 的录音。");
    }
    const payload = audio ? "录音“" + file.name + "”" : "编辑后的 " + text.length + " 字正文";
    const privacy = audio ? "录音不会自动脱敏，请先取得授权。" :
      typeof Discovery !== "undefined" && Discovery.redact(text,p,fields.maskTerms?.value) !== text
        ? "正文中可能仍有姓名、联系方式或其他敏感内容。可取消并先点「本地脱敏」。" : "";
    if (!confirm(privacy + "本次将把" + payload + "通过本机服务发送至 " +
      (selected ? ModelUI.label(selected) : "OpenAI") + "，可能产生模型费用。请确认已获授权，是否继续？")) return;
    const progress = $("#meetingProgress");
    form.dataset.busy = "1";
    progress.hidden = false;
    progress.textContent = audio ? "正在转写录音，请稍候…" : "正在生成需求验收表，请稍候…";
    const controls = form.querySelectorAll(".formbody button, input, textarea");
    controls.forEach((el) => el.disabled = true);
    try {
      if (audio) {
        const transcript = draftText(await InterviewService.transcribe(file, key));
        if (!active(form, p)) return;
        append(form, file.name, transcript);
        fields.meetingAudio.value = "";
      } else {
        const candidates = selected ? JSON.parse(await ModelUI.generate(selected, "interview", text)).rows
          : await InterviewService.generate(text, key);
        if (active(form, p)) preview(p, { name, text }, candidates, true);
      }
    } catch (err) {
      if (active(form, p)) throw err;
    } finally {
      controls.forEach((el) => el.disabled = false);
      delete form.dataset.busy;
      progress.hidden = true;
      if (audio && active(form, p)) fields.meetingText.focus();
    }
  }

  return Object.freeze({ panel: landing, action });
})();
if (typeof module !== "undefined") module.exports = InterviewUI;
