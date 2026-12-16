// 调研任务与项目绑定。未接收的结果只保存在本机服务，浏览器会话只记录任务编号。
const ResearchUI = (() => {
  const session = () => document.body.dataset.research;
  const connected = () => Team.online || !!session();
  const key = (p) => JSON.stringify(["research", Team.online ? who() : "local", p.id]);
  const memory = new Map();
  const active = (p) => {
    try {
      return sessionStorage.getItem(key(p)) || memory.get(key(p));
    } catch {
      return memory.get(key(p));
    }
  };
  function remember(p, id) {
    const k = key(p);
    if (id) memory.set(k, id);
    else memory.delete(k);
    try {
      if (id) sessionStorage.setItem(k, id);
      else sessionStorage.removeItem(k);
    } catch { /* 会话存储被禁用时使用内存。 */ }
  }
  async function request(path, body) {
    const response = await fetch("/api/research" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(session() ? { "X-Research-Session": session() } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
    });
    const data = await response.json();
    if (!response.ok)
      throw Object.assign(Error(data.error || "调研服务暂不可用"), { status: response.status });
    return data;
  }

  function home(p) {
    const pending = connected() && active(p);
    return panel(
      "按主题调研",
      '<div class="pad stack">' +
        '<div class="row"><div class="grow"><input id="researchTopic" aria-label="调研主题" maxlength="200" placeholder="例如，百炼与 Azure 的知识库权限有什么区别？"></div>' +
        btn(pending ? "查看调研进度与结果" : "AI 联网调研", "research:online", "primary", "sparkles") +
        btn("查项目原文", "research:local", "", "library") +
        btn("AI 分析项目资料", "research:analyze", "", "sparkles") + "</div>" +
        "<small>" + (connected()
          ? p.noExternal ? "当前项目已限制联网和外部 AI。可查项目原文，或在资料隐私中调整。" : "GPT Researcher 自动搜索公开资料、撰写报告并列出来源。联网前会确认主题和费用。"
          : document.body.dataset.demoRepo ? "在线演示可查项目原文，联网调研和 AI 资料分析需启动本机服务。"
          : "当前为离线页面。可直接整理项目资料，联网调研请打开本机服务。") +
        " 本地整理只检索本项目的 " + p.docs.length + " 份资料。</small></div>",
      btn("调研记录 " + (p.studies?.length || 0), "research:history", "link", "history"),
    );
  }

  const reportBody = (j) => String(j.raw || "").split("\n").filter((line) => {
    try { return !JSON.parse(line)?.claim; } catch { return true; }
  }).join("\n").trim() || "未生成报告正文，请逐条检查下面的来源和候选结论。";
  const exact = (c) => !!c.quote?.trim() && c.text.includes(c.quote);
  function candidates(j) {
    return j.cards.filter((c) => typeof c.text === "string" && c.text.trim()).slice(0, 60);
  }
  function storeResult(d, j, selection, local) {
    const refs = [], known = new Set();
    let added = 0;
    for (const [i, c] of candidates(j).entries()) {
      if (!selection["use" + i]) continue;
      let doc = local
        ? d.docs.findIndex((s) => s.id === c.docId && s.text === c.text)
        : d.docs.findIndex((s) => s.url === c.url && s.text === c.text);
      if (doc < 0) {
        if (local) throw Error("项目资料已变化，请重新检索。");
        doc = d.docs.length;
        d.docs.push({
          id: uid(), title: c.title || c.url, date: c.date || "未知",
          url: c.url, text: c.text, history: [], ver: 1,
        });
      }
      const src = d.docs[doc];
      if (!known.has(src.id)) {
        known.add(src.id);
        refs.push({ id: src.id, ver: src.ver, title: src.title, url: src.url });
      }
      const claim = c.claim || c.quote || "待从原文提炼主张";
      if (d.cards.some((a) => a.doc === doc &&
        (a.claim === claim || (local && a.quote && c.quote.includes(a.quote))))) continue;
      const matches = [d.a, d.b].filter((name) => (c.title + " " + claim).includes(name));
      d.cards.push({
        doc, claim, quote: c.quote || "", review: "",
        vendor: matches.length === 1 ? matches[0] : "客户背景",
        kind: exact(c) && ["候选事实", "分析推断"].includes(c.kind) ? c.kind : "待验证",
        field: c.field || "", value: c.value || "",
      });
      added++;
    }
    if (!refs.length) throw Error("请至少选择一项带有原文的资料。");
    d.studies ??= [];
    d.studies.unshift({
      topic: j.topic, engine: j.engine, at: now(), raw: reportBody(j),
      refs, added, mode: j.mode,
    });
    if (added) d.advice = [];
  }
  const heading = (j) => "# " + j.topic + "\n\n" + j.engine + " · 未核草稿\n\n";
  function history(p) {
    modal(
      "调研记录 · " + p.name,
      (p.studies || []).map((s, i) =>
        `<article class="stack"><h3>${h(s.topic)}</h3><small>${h(s.engine)} · ${h(fmt(s.at))} · ${s.refs.length} 份资料 · 新增 ${s.added} 条证据</small>
        <details><summary>调研草稿与当时的来源</summary><pre>${h(s.raw)}</pre>
        ${s.refs.map((ref) => {
          const pos = p.docs.findIndex((d) => d.id === ref.id);
          return row(chip("v" + ref.ver, "gray"), h(ref.title),
            p.docs[pos]?.ver !== ref.ver ? chip("来源已变化，需重查", "amber") : "",
            pos < 0 ? "" : btn("资料详情", "source:" + pos, "link"));
        }).join("")}</details>${row(btn("下载草稿", "research:download:" + i, "light", "download"), btn("证据复核", "go:claims"))}</article>`
      ).join("") || empty("保存调研结果后可在此回看草稿和来源版本。"),
      "", null, "wide",
    );
  }
  function preview(p, j, local = false) {
    const cards = candidates(j);
    const rejected = j.cards.length - cards.length;
    modal(
      local ? "项目资料摘录 · " + j.topic : "AI 调研报告 · " + j.topic,
      note(local
        ? "按相关度从项目原文提取，不联网、不调用模型。请检查上下文。"
        : "报告为未核草稿。勾选项会存入资料库并建立待复核证据，不会成为已核事实或客户承诺。") +
        (!local ? "<pre>" + h(reportBody(j)) + "</pre>" : "") +
        (rejected ? note(rejected + " 条候选没有可用正文，未加入可选列表。", "amber") : "") +
        row(chip(cards.length + " 条候选", "blue"), btn("下载本次草稿", "research:draft", "", "download")) +
        cards.map((c, i) =>
          `<article class="stack"><label class="accept"><input type="checkbox" name="use${i}" checked> ${h(c.claim || c.title)}</label>
          ${row(chip(exact(c) ? "引文匹配" : "待核原文", exact(c) ? "green" : "amber"), h(c.title), link(c.url))}
          ${local ? "" : "<blockquote>" + h(c.quote || cut(c.text, 200)) + "</blockquote>"}
          <details><summary>查看来源正文</summary><pre>${h(c.text)}</pre></details></article>`
        ).join("") +
        (!local ? btn("放弃本次结果", "research:forget", "link") : ""),
      "保存草稿与勾选资料",
      async (sel) => {
        if (proj().id !== p.id) throw Error("已切换项目，请返回原项目。");
        const ok = await change("保存调研 · " + cut(j.topic, 80),
          (d) => storeResult(d, j, sel, local), "sources");
        if (ok && !local) remember(p, null);
      }, "wide",
    );
    if (!local && typeof LibraryUI !== "undefined") LibraryUI.attach(p,j,cards,()=>{remember(p,null);render()});
    // 草稿通过按钮直接下载，无须经过服务器。
    $('#pop [data-a="research:draft"]').onclick = () =>
      save("调研草稿.md", heading(j) + reportBody(j) + "\n\n" +
        cards.map((c) => "- " + c.title + " " + (c.url || "")).join("\n"));
  }

  function localStudy(p, topic) {
    const hits = Sources.search(p.docs, topic, 25);
    const seen = new Set();
    const cards = [];
    for (const item of hits) {
      if (seen.has(item.docId)) continue;
      seen.add(item.docId);
      const doc = p.docs.find((s) => s.id === item.docId);
      cards.push({
        ...item, text: doc.text, claim: item.quote,
        kind: "候选事实", field: "", value: "",
      });
      if (cards.length === 8) break;
    }
    return {
      topic, engine: "本地 BM25 检索", mode: "原文摘录", cards,
      raw: cards.map((c, i) => "【" + (i + 1) + "】" + c.title + "\n" + c.quote).join("\n\n"),
    };
  }

  function watch(p, id) {
    remember(p, id);
    modal("AI 联网调研", '<div id="taskProgress" role="status"></div>' +
      note("可关闭窗口继续工作。在本项目首页查看进度。结果临时保留，完成后请及时保存。") +
      row(btn("后台运行", "close"), btn("取消本次调研", "research:cancel")));
    const holder = $("#taskProgress");
    const current = () => holder.isConnected && $("#pop").open &&
      app.id === "field" && proj().id === p.id && active(p) === id;
    async function poll() {
      if (!current()) return;
      try {
        const task = await request("/" + encodeURIComponent(id));
        if (!current()) return;
        if (task.status === "done") return preview(p, task.result);
        if (["failed", "cancelled"].includes(task.status)) {
          remember(p, null);
          render();
          if ($("#researchTopic")) $("#researchTopic").value = task.topic;
          return modal(task.stage, note(task.error || task.stage, "amber") +
            btn("重新核对主题", "research:online", "primary"));
        }
        holder.innerHTML = "<h3>" + h(task.topic) + "</h3><p>" + h(task.stage) + "</p>";
        setTimeout(poll, 1500);
      } catch (e) {
        if (!current()) return;
        if (e.status === 404) {
          remember(p, null);
          render();
        }
        modal("未能读取调研进度", note(e.message, "amber") +
          (e.status === 404 ? "" : btn("重新连接", "research:online")));
      }
    }
    render();
    poll();
  }

  async function online(p, topic) {
    if (p.noExternal && !active(p)) return actionPrivacy();
    if (!connected()) {
      if (document.body.dataset.demoRepo) {
        return modal("联网调研需要本机服务",
          note("在线演示可直接检索模拟资料。自动搜索公开网页需在本机安装 GPT Researcher，配置 OpenAI 和 Tavily。") +
          row(btn("查项目原文", "research:local", "primary", "library"),
            link("https://github.com/" + document.body.dataset.demoRepo + "#quickstart", "查看启动说明")));
      }
      return modal("打开 AI 联网调研",
        note("离线 HTML 无法独立运行 GPT Researcher。双击源码包 fieldbrief 文件夹中的“启动调研.command”（Windows 选 .bat），在打开的本机页面配置密钥。") +
        "<p>本机服务与离线文件分别保存数据。迁移资料请先备份，恢复备份会替换目标工作区。</p>" +
        '<a class="bt primary" target="_blank" rel="noopener noreferrer" href="http://127.0.0.1:8767/">打开已启动的本机调研工作台</a>' +
        btn("仅整理当前项目资料", "research:local"));
    }
    if (active(p)) return watch(p, active(p));
    const config = await request("");
    if (app.id !== "field" || proj()?.id !== p.id) return;
    const canSetup = config.personal && !config.missing.includes("gpt-researcher");
    let needsKeys = !config.ready && canSetup;
    const available = config.ready || canSetup;
    const products = topic.startsWith("产品目录｜");
    modal(products ? "查公司产品与服务 · GPT Researcher" : "AI 联网调研 · GPT Researcher",
      input("公开调研主题", "topic", topic, "text", 'maxlength="200" minlength="2" placeholder="例如，百炼与 Azure 的知识库权限有什么区别？"') +
      input("调研目标", "mode", "竞品比较", products
        ? [["竞品比较", "核对公司产品和服务"]] : ["竞品比较", "客户拜访"]) +
      (products ? "<small>请保留开头的“产品目录｜公司名称｜”，以便查完后从官网原文提取产品。</small>" : "") +
      (needsKeys
        ? note("首次使用需配置两项密钥。仅在本机服务运行期间保留，不写入项目或导出文件。") +
          columns(input("OpenAI API Key", "openai", "", "password", 'autocomplete="off"'),
            input("Tavily API Key", "tavily", "", "password", 'autocomplete="off"'))
        : !available ? note("尚缺 " + config.missing.join("、") +
          (config.personal ? "。请重新启动并完成首次依赖安装。" : "。请联系团队服务管理员配置。"), "amber")
        : "") +
      (config.temporary ? btn("清除本机临时密钥", "research:clear", "link") : "") +
      (available
        ? note("只发送上述主题与调研目标。模型和搜索服务会处理公开网页内容，可能产生费用。请勿输入客户机密或个人信息。", "amber") +
          '<label class="accept"><input type="checkbox" name="consent">我确认主题可公开，并授权本次调用 OpenAI 和 Tavily。</label>'
        : ""),
      available ? "开始调研" : "",
      available ? async (v) => {
        if (!v.consent) throw Error("请先确认本次联网和费用授权。");
        if (proj() !== p || p.noExternal) throw Error("项目或隐私设置已变更，请重新核对。");
        if (needsKeys) {
          await request("/credentials", { openai: v.openai, tavily: v.tavily });
          needsKeys = false;
          for (const el of document.querySelectorAll('#pop input[type="password"]')) {
            el.value = "";
            el.disabled = true;
            el.required = false;
          }
        }
        const task = await request("", { topic: v.topic, mode: v.mode, consent: true });
        watch(p, task.id);
      } : null,
    );
  }
  async function action(p, x, y) {
    const topic = $("#researchTopic")?.value.trim() || "";
    if (x === "online") {
      try { return await online(p, topic); }
      catch (e) {
        if (e instanceof TypeError) throw Error("无法连接调研服务，请确认本机服务仍在运行并刷新页面。");
        throw e;
      }
    }
    if (x === "clear")
      return modal("清除临时密钥",
        note("会同时停止本机个人版的调研任务，丢弃还未保存的结果。已保存的资料不受影响。", "amber"),
        "确认清除", async () => {
          await request("/clear", { confirm: true });
          remember(p, null);
          closeModal();
          render();
          toast("临时密钥已清除");
        });
    if (x === "analyze") {
      if (topic.length < 2) throw Error("请先输入要从项目资料查证的问题。");
      const result = localStudy(p,topic);
      if (!result.cards.length) throw Error("项目里未找到匹配原文，请换个关键词或添加资料。");
      const text = ["调研问题　" + topic, ...result.cards.map((c,i) =>
        "【" + (i+1) + "】" + c.title + "\n" + (c.snippet || c.quote).slice(0,1200))].join("\n\n");
      return ModelUI.compose({title:"AI 分析项目资料",task:"research",text,
        done:reply=>ModelUI.draft("基于项目原文的分析",reply,"资料分析")});
    }
    if (x === "local") {
      if (topic.length < 2) throw Error("请先输入调研主题，至少两个字。");
      const result = localStudy(p, topic);
      if (!result.cards.length)
        return modal("没有匹配的项目资料", note("请更换关键词，或先添加产品手册、客户需求等资料。") +
          btn("添加资料", "addDoc", "primary"));
      return preview(p, result, true);
    }
    if (x === "history") return history(p);
    if (x === "download") {
      const s = p.studies[y];
      return save("调研草稿.md", heading(s) + s.raw + "\n\n" +
        s.refs.map((r) => "- " + r.title + " v" + r.ver + " " + (r.url || "")).join("\n"));
    }
    if (x === "cancel" || x === "forget") {
      if (x === "cancel") {
        const task = await request("/" + encodeURIComponent(active(p)) + "/cancel", {});
        if (task.status === "done") return preview(p, task.result);
        toast(task.stage);
      }
      remember(p, null);
      closeModal();
      render();
    }
  }
  return { home, action, localStudy, storeResult, online, active, connected };
})();
