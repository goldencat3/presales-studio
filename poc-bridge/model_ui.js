// 两个工作台共用。只在用户预览并确认后发送正文，前端不保存密钥。
const ModelUI = (() => {
  const available = () => !!document.body.dataset.research || Team.online;
  const local = "http://127.0.0.1:8767/";
  const provider = c => c.providers.find(p => p.id === c.provider);
  const label = c => (provider(c)?.name || c.provider) + " · " + c.model;
  const stillHere = (form, project) =>
    form?.isConnected && $("#pop").open && proj() === project;
  async function request(path = "", body) {
    if (path === "/generate" && proj().noExternal) throw Error("本项目已限制外部 AI 调用。");
    if (!available()) throw Error("请先打开本机工作台。");
    const session = document.body.dataset.research;
    let response, value;
    try {
      response = await fetch("/api/model" + path, {
        method: body ? "POST" : "GET",
        headers: { ...(session ? {"X-Research-Session":session} : {}),
          ...(body ? {"Content-Type":"application/json"} : {}) },
        credentials:"same-origin", cache:"no-store", redirect:"error",
        body:body ? JSON.stringify(body) : undefined,
      });
      value = await response.json();
    } catch {
      throw Error("没有收到模型服务的响应，请检查本机服务。请求可能已经发出，请先核对再重试。");
    }
    if (!response.ok)
      throw Object.assign(Error(value.error || "请求未完成。"), {status:response.status});
    return value;
  }
  function offline() {
    if (document.body.dataset.demoRepo) {
      return modal("如何使用自己的 AI 模型",
        note("在线演示仅在浏览器内处理模拟资料，无法填写密钥。可直接体验选型、复测和报告导出。") +
        "<p>从 GitHub 下载源码，使用 Python 3.12 或更高版本启动 fieldbrief/launch.py。在本机工作台中配置自己的模型。</p>" +
        link("https://github.com/" + document.body.dataset.demoRepo + "#quickstart", "查看本机使用说明"));
    }
    modal("连接自己的 AI 模型", note("当前为离线文件。生成 PPT、PDF 和核算测试结果都可以离线使用。") +
      "<p>需要 AI 时，双击源码包 fieldbrief 目录中的「启动调研.command」（Windows 使用 .bat）。启动后在本机工作台打开「AI 模型设置」。使用自带模型无需安装 GPT Researcher。</p>" +
      '<a class="bt primary" href="' + local + '" target="_blank" rel="noopener noreferrer">打开本机工作台</a>' +
      "<small>本机网址与离线文件使用不同存储。迁移前请分别备份，恢复会替换目标工作区。</small>");
  }
  function editor(c, resume) {
    const p = proj();
    const choice = provider(c) || c.providers[0];
    const list = c.providers.map(o => [o.id,o.name]);
    const ttl = Math.max(1, Math.ceil(c.expiresIn / 60));
    const flags = c.configured ? '<article class="stack">' +
      row(chip("已配置","green"), "<b>" + h(label(c)) + "</b>") +
      "<small>约 " + ttl + " 分钟后清除。测试只发送一句问候，可能产生费用。</small>" +
      row(btn("测试连接","model:test","light","sparkles"),btn("清除密钥","model:clear","link")) +
      '<div role="status" id="modelStatus"></div></article>' : "";
    modal("AI 模型设置", (p.noExternal ? note("本项目已限制资料外发。保存和测试模型配置不解除限制，测试不含项目资料。") : "") + flags +
      "<p>用自己的 API 账户整理纪要、分析资料、提取产品、设计方案和生成报告摘要。调用费用由所选服务商向你收取。聊天会员和 API 额度可能分开计费。</p>" +
      input("服务商", "aiProvider", choice.id, list) +
      '<small id="modelEndpoint"></small>' +
      input("模型 ID", "aiModel", c.model || choice.model, "text", 'maxlength="128" autocomplete="off" spellcheck="false"') +
      input(c.configured ? "更换配置需输入新的 API Key" : "API Key", "aiKey", "", "password", 'maxlength="512" autocomplete="off" spellcheck="false"') +
      "<small>密钥只在服务进程内存中保留，最长 2 小时。团队版请使用个人账号，公用电脑使用后请清除。保存配置不会调用模型。</small>" +
      "<details><summary>联网搜索、录音与其他接口</summary><p>项目资料分析直接使用这里的模型。自动搜索公开网页由 GPT Researcher 执行，需要另配 OpenAI 和 Tavily。录音转文字单独使用 OpenAI。</p><p>其他兼容接口可由管理员设置受信任的 HTTPS 服务地址，再重启服务。配置方式见使用说明。</p></details>",
      c.configured ? "更新配置" : "保存配置", async v => {
        const form = $("#dialogform");
        form.elements.aiKey.value = "";
        const next = await request("/config",{provider:v.aiProvider,model:v.aiModel,key:v.aiKey});
        if (!stillHere(form,p)) return;
        if (resume) return resume(next);
        editor(next);
        $("#modelStatus").textContent = "已保存，可点击「测试连接」检查模型和密钥。";
      });
    const form = $("#dialogform"), select = form.elements.aiProvider;
    $("#pop").addEventListener("close", () => form.replaceChildren(), {once:true});
    const display = reset => {
      const option = c.providers.find(o => o.id === select.value);
      $("#modelEndpoint").textContent = "发送地址　" + option.base;
      if (reset) {
        form.elements.aiModel.value = option.model;
        form.elements.aiKey.value = "";
      }
    };
    select.onchange = () => display(true);
    display(false);
    if (c.configured) {
      const status = $("#modelStatus");
      const test = form.querySelector('[data-a="model:test"]');
      const clear = form.querySelector('[data-a="model:clear"]');
      test.onclick = () => run(async () => {
        if (!confirm("向已保存的 " + label(c) + " 发送一条测试消息？不含项目内容，可能产生少量费用。")) return;
        status.textContent = "正在测试连接…";
        $("#err").textContent = "";
        test.disabled = true;
        try {
          await request("/test",{consent:true,configId:c.configId});
          if (stillHere(form,p)) status.textContent = "连接成功，模型已响应。";
        } catch (e) {
          status.textContent = "";
          if (stillHere(form,p)) throw e;
        } finally { test.disabled = false; }
      });
      clear.onclick = () => run(async () => {
        const next = await request("/clear",{});
        if (stillHere(form,p)) { editor(next, resume); toast("已清除模型密钥"); }
      });
    }
  }
  async function open() {
    if (!available()) return offline();
    const p = proj();
    const c = await request();
    if (proj() === p) editor(c);
  }
  async function compose(options) {
    const {title, task, text, done} = options, p = proj();
    if (!available()) return offline();
    if (p.noExternal) return actionPrivacy();
    if (!text || text.length > 50000) throw Error("一次最多发送 5 万字，请缩小范围。");
    const c = await request();
    if (proj() !== p) return;
    function preview(config) {
      if (!config.configured) return editor(config, preview);
      modal(title, row(chip("仅发送下方内容","blue"), h(label(config))) +
        "<small>" + h(provider(config)?.base) + "</small>" +
        opt("发送前可删去敏感信息", "aiText", text, "area", 'style="min-height:240px" maxlength="50000" spellcheck="false"') +
        (typeof Discovery !== "undefined" && app.id === "field" ?
          row(btn("本地脱敏", "model:redact", "light", "shield-check"), "<small>替换常见个人信息，仍需人工检查公司名、业务机密和数字。</small>") : "") +
        note("请确认你有权将这些内容交给所选模型处理。服务商可能收费，生成结果需人工审核。","amber") +
        '<div role="status" id="modelProgress"></div>', "确认发送并生成", async v => {
          if (!v.aiText) throw Error("请保留要分析的内容。");
          if (proj() !== p) throw Error("项目已变更，请重新选择。");
          const form = $("#dialogform"), status = $("#modelProgress");
          const submit = form.querySelector('[type=submit]');
          form.elements.aiText.readOnly = true;
          if (mask) mask.disabled=true;
          submit.disabled = true;
          status.textContent = "正在请求模型，请稍候…";
          try {
            const result = await generate(config,task,v.aiText);
            if (stillHere(form,p)) done(result, config, v.aiText);
          } catch (e) {
            if (stillHere(form,p)) throw e;
          } finally {
            if (form.isConnected) {
              submit.disabled = false;
              form.elements.aiText.readOnly = false;
              if (mask) mask.disabled=false;
              status.textContent = "";
            }
          }
        }, "wide");
      const mask=$('#dialogform [data-a="model:redact"]');
      if (mask) mask.onclick=()=>{
        const el=$("#dialogform").elements.aiText;
        el.value=Discovery.redact(el.value,p);
        el.focus();
      };
    }
    preview(c);
  }
  async function generate(c, task, text) {
    if (proj().noExternal) throw Error("本项目已限制外部 AI 调用。");
    if (!c.configured || !c.configId) throw Error("请先配置个人模型。");
    const response = await request("/generate",{task, text, consent:true,configId:c.configId});
    if (!response.text?.trim()) throw Error("模型返回了空内容，请检查模型设置。");
    return response.text.trim();
  }
  function draft(title, text, filename) {
    modal(title, note("以下为 AI 草稿，请对照原始材料核实。不会修改评分或确认记录。") +
      opt("可编辑草稿","modelDraft",text,"area",'style="min-height:300px"'),
      "下载草稿", v => { save(filename + ".md", v.modelDraft); closeModal(); }, "wide");
  }
  return Object.freeze({available, config:()=>request(), open, label, compose, generate, draft});
})();
