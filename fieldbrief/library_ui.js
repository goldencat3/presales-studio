// 公司产品目录只使用用户核对过的公开来源。模型无权写入目录、设置依赖或修改评分。
const LibraryUI = (() => {
  const prefix = "产品目录｜";
  const unknown = "待核实";
  const maxSources = 12;
  const clean = value => typeof value === "string" ? value.trim() : "";
  const normalize = value => value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

  function topicFor(name) {
    const company = clean(name);
    if (!company || company.length > 80 || /[\r\n｜]/.test(company))
      throw Error("请填写可公开的公司名称，最长 80 字。");
    return prefix + company + "｜请优先检索这家公司官网和当前产品文档，列出在售产品与服务的原名、功能、适用场景和技术边界。逐项附原文和链接，区分已下线的产品。";
  }
  function sourcesFor(cards, selected) {
    const sources = [], seen = new Set();
    for (const [i, card] of cards.entries()) {
      if (!selected.has("use" + i)) continue;
      let url;
      try { url = new URL(card.url); } catch { /* 下面统一拒绝无效来源。 */ }
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password ||
          url.href.length > 4000 || clean(card.text).length < 8)
        throw Error("第 " + (i + 1) + " 项没有可用的网页地址或正文，请取消勾选。");
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      const match = card.quote ? card.text.indexOf(card.quote) : -1;
      const start = Math.max(0, Math.min(match - 1000, card.text.length - 3500));
      sources.push({
        id: "S" + (sources.length + 1), url: url.href, title: clean(card.title).slice(0, 200),
        text: card.text.slice(start, start + 3500).replace(/\r\n?/g, "\n").trim(),
      });
    }
    if (!sources.length || sources.length > maxSources)
      throw Error("请打开原文核对后，勾选 1 至 " + maxSources + " 个不同的来源。");
    return sources;
  }
  function prompt(company, sources) {
    return ["公司名称　" + company,
      ...sources.map(s => "【" + s.id + "】" + s.title + "\n" + s.text)].join("\n\n");
  }

  function parse(reply, sources, company, existing, sent = prompt(company, sources)) {
    let data;
    try {
      data = JSON.parse(clean(reply).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
    } catch { /* 统一提示用户核查输出格式。 */ }
    if (!Array.isArray(data?.items) || data.items.length > 12)
      throw Error("未得到符合格式的产品目录。请缩小调研范围，每次最多提取 12 项。");
    const taken = new Set(existing.map(item => item.id));
    const names = new Set(existing.map(item => normalize(item.name)));
    const items = [];
    let serial = 1, duplicates = 0;
    for (const item of data.items) {
      const ref = sources.find(s => s.id === item?.source);
      const name = clean(item?.name), quote = clean(item?.quote);
      // 同时核对来源正文和实际发送内容，不能挪用另一份来源、调研报告或已删除的段落。
      const section = ref && sent.split("【" + ref.id + "】")[1]?.split(/【S\d+】/)[0];
      if (!ref || !section || !name || name.length > 160 || !["产品", "服务"].includes(item.type) ||
          (!ref.title.includes(name) && !ref.text.includes(name)) || !section.includes(name) ||
          quote.length < 8 || quote.length > 240 || !ref.text.includes(quote) || !section.includes(quote))
        continue;
      if (names.has(normalize(name))) { duplicates++; continue; }
      const tags = Array.isArray(item.capabilities)
        ? [...new Set(item.capabilities.map(clean).filter(s => s && s.length <= 80 && !/[|｜\r\n\t]/.test(s)))].slice(0, 15)
        : [];
      let id;
      do { id = "WEB-" + String(serial++).padStart(3, "0"); } while (taken.has(id));
      names.add(normalize(name));
      items.push({
        id, name, line: clean(item.line) || company, type: item.type,
        capabilities: tags, requires: [], excludes: [],
        feature: clean(item.feature) || unknown, description: clean(item.description) || unknown,
        boundary: clean(item.boundary) || unknown, source: ref.url, quote,
      });
    }
    return { items, duplicates, rejected: data.items.length - items.length - duplicates };
  }

  function review(p, result, onSaved) {
    const {items, rejected, duplicates} = result;
    const summary = [
      rejected ? "已跳过 " + rejected + " 项名称、类型或引文不符合要求的候选。" : "",
      duplicates ? "已跳过 " + duplicates + " 项同名产品或服务。" : "",
    ].join("");
    if (!items.length)
      return modal("没有可添加的产品或服务", note(summary + "请核对官网、调整来源或手动录入。") +
        row(btn("重新选择来源", "library:search", "primary"), btn("手动录入", "solution:item")));
    modal("核对产品与服务 · " + items.length + " 项",
      note(summary + "名称和引文已在所选来源中找到。请回到原文核对版本、场景和限制，勾选要添加的项目。仅把勾选项与出处追加到目录，不改变已有产品和证据。") +
      items.map((item, i) =>
        '<article class="stack"><label class="accept"><input type="checkbox" name="include' + i + '"> ' +
          h(item.name) + '</label>' +
          row(chip(item.id), link(item.source, "核对原文 · " + new URL(item.source).hostname)) +
          "<blockquote>" + h(item.quote) + "</blockquote>" +
          columns(opt("产品线", "line" + i, item.line), opt("类型", "type" + i, item.type, ["产品", "服务"])) +
          opt("覆盖条件 · 多项用 | 分隔", "tags" + i, item.capabilities.join("|")) +
          opt("功能说明", "feature" + i, item.feature, "area", 'maxlength="4000"') +
          columns(opt("适用场景", "scene" + i, item.description, "area"),
            opt("技术边界", "boundary" + i, item.boundary, "area", 'maxlength="4000"')) +
        "</article>").join(""),
      "勾选项加入目录", async v => {
        if (proj() !== p) throw Error("项目已变更，请重新核对目录。");
        const selected = items.flatMap((item, i) => {
          if (!v["include" + i]) return [];
          if (!v["tags" + i]) throw Error("请填写“" + item.name + "”的覆盖条件。");
          return [{ ...item, line: v["line" + i], type: v["type" + i],
            capabilities: v["tags" + i].split(/[|｜]/).map(clean),
            feature: v["feature" + i] || unknown, description: v["scene" + i] || unknown,
            boundary: v["boundary" + i] || unknown }];
        });
        if (!selected.length) throw Error("请至少勾选一项已核对的产品或服务。");
        const ok = await change("加入目录 · " + selected.length + " 项产品与服务",
          d => SolutionUI.replaceCatalog(d, [...SolutionUI.catalog(d), ...selected]), "library");
        if (ok) onSaved();
      }, "wide");
  }

  // 复用联网调研的授权、任务状态和来源预览。普通调研与资料保存流程保持独立。
  function attach(p, job, cards, onSaved) {
    if (!job.topic?.startsWith(prefix) || !cards.length || p.noExternal) return;
    const company = job.topic.slice(prefix.length).split("｜")[0].trim();
    if (!company) return;
    const form = $("#dialogform");
    form.querySelector("h2").textContent = "核对产品来源 · " + company;
    const report = form.querySelector(".formbody > pre");
    if (report) {
      const details = document.createElement("details");
      details.innerHTML = "<summary>展开 AI 调研草稿</summary>";
      report.replaceWith(details);
      details.append(report);
    }
    form.querySelectorAll('[name^="use"]').forEach(el => { el.checked = false; });
    const button = document.createElement("button");
    button.type = "button";
    button.className = "bt primary";
    button.id = "extractProducts";
    button.textContent = "AI 提取产品与服务";
    const saveDraft = form.querySelector('[type="submit"]');
    saveDraft.textContent = "仅存草稿与资料";
    saveDraft.className = "bt";
    const footer = form.querySelector(".formfoot");
    footer.classList.add("row");
    footer.append(button);
    form.querySelector(".formbody > .note").outerHTML = note(
      "先打开官网核对原文，勾选最多 12 个来源。AI 只读取下次确认的公司名、网页标题和每页最多 3500 字的正文，提取结果由你勾选加入目录。仅保存调研草稿和资料会结束本次任务。");
    button.onclick = () => run(async () => {
      if (proj() !== p || p.noExternal) throw Error("项目或隐私设置已变更，请重新核对。");
      const sources = sourcesFor(cards, new FormData(form));
      button.disabled = true;
      try {
        await ModelUI.compose({
          title: "AI 提取产品与服务", task: "catalog", text: prompt(company, sources),
          done: (reply, config, sent) =>
            review(p, parse(reply, sources, company, SolutionUI.catalog(p), sent), onSaved),
        });
      } finally { button.disabled = false; }
    });
  }
  function page(p) {
    const items = SolutionUI.catalog(p);
    const pending = ResearchUI.connected() && ResearchUI.active(p);
    const help = pending ? "本项目有一项调研尚未处理。完成或放弃后可开始新的检索。"
      : p.noExternal ? "项目已限制外发。可手动录入，或按模板导入 Excel、CSV 和 TSV 文件。"
      : ResearchUI.connected() ? "只填可公开的公司名。GPT Researcher 搜索公开资料，再用自带模型提取候选。请核对官网，检索结果可能不全。"
      : "联网查产品需启动本机服务并配置 GPT Researcher 和 AI 模型。离线可手动录入或导入 Excel、CSV 和 TSV。";
    return base("产品与服务", "整理公司能交付的产品和服务，用于按客户验收条件设计方案。",
      row(btn("手动录入", "solution:item", "", "plus"),
        btn("导入公司目录", "solution:import", "primary", "upload"))) +
      panel("按公司名称查产品", '<div class="pad stack">' +
        row(pending || p.noExternal ? "" :
          '<div class="grow"><input id="libraryCompany" aria-label="公司名称" maxlength="80" placeholder="输入公司全称，例如某某科技有限公司"></div>',
          btn(pending ? "查看调研进度与结果" : p.noExternal ? "查看隐私设置" : "AI 联网查产品",
            "library:search", "light", p.noExternal ? "shield-check" : "sparkles")) +
        "<small>" + h(help) + "</small></div>") +
      panel("本项目目录 · " + items.length + " 项",
        items.length ? SolutionUI.catalogTable(items, true) :
          empty("可下载模板批量填写，或手动录入产品和服务。"),
        row(btn("下载模板", "solution:template", "", "sheet"),
          items.length ? btn("导出目录", "solution:export", "", "download") : "",
          items.length ? btn("按验收表设计方案", "go:design", "primary") : "")) +
      (items.length ? "<small>点击一行可查看来源、修改条目。目录保存在本项目，导出后可在其他项目复用。</small>" : "");
  }
  function action(p, x) {
    if (x !== "search") return;
    if (p.noExternal || !ResearchUI.connected() || ResearchUI.active(p))
      return ResearchUI.online(p, "");
    if (SolutionUI.catalog(p).length >= Catalog.limit)
      throw Error("本项目已达到 " + Catalog.limit + " 项上限，请先调整目录或新建项目。");
    return ResearchUI.online(p, topicFor($("#libraryCompany")?.value));
  }
  return Object.freeze({ panel: page, action, attach, topicFor, sourcesFor, prompt, parse });
})();
if (typeof module !== "undefined") module.exports = LibraryUI;
