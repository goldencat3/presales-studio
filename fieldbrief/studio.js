// 两个工作台共用的项目、操作记录与交付界面。
const $ = (s) => document.querySelector(s);
const h = (x) =>
  String(x ?? "").replace(
    /[<>&"']/g,
    (m) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[
        m
      ],
  );
const icon = (id, size = 17) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] || ICONS.dot}</svg>`;
const btn = (label, a, cls = "", ic = "") =>
  `<button type="button" class="bt ${cls}" data-a="${h(a)}">${ic ? icon(ic) : ""}${h(label)}</button>`;
const ib = (ic, a, title) =>
  `<button type="button" class="ib" aria-label="${h(title)}" title="${h(title)}" data-a="${h(a)}">${icon(ic)}</button>`;
const chip = (t, c = "") => `<span class="chip ${c}">${h(t)}</span>`;
const avatar = (t) =>
  `<span class="avatar">${h([...String(t || "・")].slice(-2).join(""))}</span>`;
const row = (...v) => '<div class="row">' + v.join("") + "</div>";
const input = (label, k, v = "", kind = "text", extra = "", required = true) =>
  `<label>${h(label)}${
    Array.isArray(kind)
      ? `<select name="${k}" ${extra} ${required ? "required" : ""}>${kind
          .map((o) => {
            const [id, n] = Array.isArray(o) ? o : [o, o];
            return `<option value="${h(id)}" ${id == v ? "selected" : ""}>${h(n)}</option>`;
          })
          .join("")}</select>`
      : kind === "area"
        ? `<textarea name="${k}" rows="3" ${extra} ${required ? "required" : ""}>${h(v)}</textarea>`
        : `<input name="${k}" value="${h(v)}" type="${kind}" ${extra} ${required ? "required" : ""}>`
  }</label>`;
const opt = (l, k, v, t = "text", extra = "") =>
  input(l, k, v, t, extra, false);
const columns = (...a) => `<div class="cols">${a.join("")}</div>`;
const note = (s, c = "") =>
  `<div class="note ${c}">${icon("circle-alert")}<div>${h(s)}</div></div>`;
const panel = (title, body, actions = "", cls = "") =>
  `<section class="panel ${cls}">${title ? `<div class="panelhead"><h3>${h(title)}</h3>${actions}</div>` : ""}${body}</section>`;
const table = (heads, rows) =>
  `<div class="scroll"><table><thead><tr>${heads.map((a) => `<th>${h(a)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>${rows.length ? "" : empty("这里还没有记录")}</div>`;
const tr = (action, ...cells) =>
  `<tr ${action ? `tabindex="0" role="button" data-a="${h(action)}"` : ""}>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const empty = (t) => `<div class="empty">${icon("inbox", 22)} ${h(t)}</div>`;
const link = (u, name = "打开原文") => {
  try {
    let v = new URL(u);
    if (!/^https?:$/.test(v.protocol) || v.username || v.password) return "";
    return `<a href="${h(v.href)}" target="_blank" rel="noopener noreferrer">${h(name)} ${icon("arrow-up-right", 13)}</a>`;
  } catch {
    return "";
  }
};
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(3)), (v) =>
    v.toString(36),
  ).join("");
const now = () => new Date().toISOString();
const day = (n = 0) => {
  let d = new Date();
  d.setDate(d.getDate() + n);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const fmt = (t) =>
  t
    ? new Date(t).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
const cut = (t, n = 45) =>
  String(t || "").length > n ? String(t).slice(0, n) + "…" : String(t || "");
const pct = (n, d) => (d ? Math.round((n * 100) / d) : 0);
const money = (n) =>
  "¥" + Number(n).toLocaleString("zh-CN", { maximumFractionDigits: 0 });
function save(name, data) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    data instanceof Blob
      ? data
      : new Blob(
          [typeof data === "string" ? data : JSON.stringify(data, null, 2)],
          { type: "text/plain;charset=UTF-8" },
        ),
  );
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function pick(accept, callback) {
  let f = document.createElement("input");
  f.type = "file";
  f.accept = accept;
  f.onchange = () =>
    run(async () => {
      const file = f.files[0];
      if (file) await callback(await OfficeIO.read(file), file.name);
    });
  f.click();
}
const jsonFile = (cb) => pick(".json", (text) => cb(JSON.parse(text)));
const suite = !!document.body.dataset.suite;
const demoRepo = document.body.dataset.demoRepo;
function demoNotice() {
  if (!demoRepo) return "";
  const other = app.id === "field" ? "体验 PoC 验证" : "体验售前选型";
  return `<section class="public-demo no-print" aria-label="在线演示说明">
    <span><b>在线演示</b>　请使用模拟资料。数据仅存于当前浏览器，AI 需在本机启动。</span>
    <div class="row">${btn(other, "other", "link", "arrow-right-left")}
    ${link("https://github.com/" + demoRepo, "GitHub 源码")}</div></section>`;
}
let app,
  db,
  index = 0,
  tab = "",
  filter = "",
  query = "",
  timer,
  submitting = false,
  submitFn = null;
const proj = () => db.projects[index],
  who = () => Team.user.name;
const logo = () =>
  `<b class="logo">${icon(app.id === "bridge" ? "layers" : "scan-search", 23)}</b>${app.brand}`;
const base = (title, subtitle, actions = "") =>
  `<div class="heading"><div><h1>${h(title)}</h1><p>${h(subtitle)}</p></div>${actions}</div>`;
const tabbar = (items, active, prefix = "filter") =>
  `<div class="tabs">${items.map(([key, label, n]) => `<button class="${active === key ? "active" : ""}" data-a="${prefix}:${h(key)}">${h(label)}${n != null ? `<small>${n}</small>` : ""}</button>`).join("")}</div>`;
const stat = (title, val, hint, ic, cls = "") =>
  `<div class="stat ${cls}"><div>${icon(ic)}${h(title)}</div><strong>${h(val)}</strong><small>${h(hint)}</small></div>`;
function toast(text) {
  clearTimeout(timer);
  $("#toast").textContent = text;
  timer = setTimeout(() => ($("#toast").textContent = ""), 4200);
}
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof Error)) console.warn(e);
    if (e.status === 401 && Team.online) {
      db = null;
      login();
      toast(e.message);
      return;
    }
    const t =
      e instanceof SyntaxError
        ? "无法识别文件，请检查格式。"
        : e.message || String(e);
    if ($("#pop").open && $("#err")) $("#err").textContent = t;
    else toast(t);
  }
}
function closeModal() {
  if ($("#pop").open) $("#pop").close();
  submitFn = null;
}
function modal(title, body, label = "", fn = null, size = "") {
  submitFn = fn;
  const dialog = $("#pop");
  dialog.className = size;
  dialog.innerHTML = `<form id="dialogform"><div class="panelhead"><h2>${h(title)}</h2>${ib("x", "close", "关闭")}</div><div class="formbody stack">${body}<p id="err" role="alert"></p></div>${label ? `<div class="formfoot">${btn("取消", "close")}<button class="bt primary" type="submit">${h(label)}</button></div>` : ""}</form>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector(".formbody").scrollTop = 0;
}
function go(t = app.nav[0][0]) {
  closeModal();
  document.body.classList.remove("mobile");
  tab = app.id === "bridge" && t === "issues" ? "execute" : t;
  filter = "";
  query = "";
  render();
  window.scrollTo(0, 0);
}
async function change(noteText, fn, target = "", newIndex = index) {
  if (Team.user.role === "viewer") throw Error("只读账号不能保存变更");
  let next = structuredClone(db);
  fn(next.projects[index], next);
  const p = next.projects[newIndex];
  app.validate(p);
  next.log.unshift({
    at: now(),
    name: who(),
    topic: p.name,
    id: p.id,
    text: noteText,
  });
  next.log = next.log.slice(0, 500);
  try {
    await Team.write(next, noteText);
  } catch (e) {
    if (e.status !== 409) throw e;
    modal(
      "发现更新，未覆盖他人的修改",
      note(
        "请先保存自己的修改副本，再加载团队最新版本，逐条核对后重新提交。",
        "amber",
      ) +
        row(
          btn("下载我的副本", "draft", "", "download"),
          btn("加载最新版本", "reload", "primary", "refresh-cw"),
        ),
    );
    $('#pop [data-a="draft"]').onclick = () =>
      save(app.id + "-conflict.json", next);
    return false;
  }
  db = next;
  index = newIndex;
  closeModal();
  if (target) go(target);
  else render();
  toast(noteText);
  return true;
}
const addProject = (project, text = "新建项目", target = app.nav[0][0]) =>
  change(
    text,
    (_, draft) => draft.projects.push(project),
    target,
    db.projects.length,
  );
const renderLog = (events) =>
  events.length
    ? events
        .map(
          (e) =>
            `<div class="event">${avatar(e.name)}<div>${h(e.text)}<small>${h(e.name)} · ${h(fmt(e.at))} · ${h(e.topic)}</small></div></div>`,
        )
        .join("")
    : empty("保存操作后会出现在这里");
function render() {
  const p = proj(),
    nav = [
      ...app.nav,
      ["log", "操作记录", "history"],
      ["config", "工作区设置", "settings"],
    ];
  const current = nav.find(([k]) => k === tab);
  const buttons = nav
    .map(
      ([id, label, ic], i) =>
        (i === app.nav.length
          ? '<small class="group">团队与数据</small>'
          : "") +
        btn(label, "go:" + id, "nav " + (tab === id ? "active" : ""), ic),
    )
    .join("");
  $("#app").innerHTML =
    `<aside class="sidebar"><div class="brand">${logo()}</div>
 <button class="switch" data-a="projects"><small>当前项目　${p.demo ? "演练" : ""}</small><b>${h(p.name)}</b>${icon("chevrons-up-down", 15)}</button>
 <small class="group">${app.id === "bridge" ? "验证管理" : "售前工作"}</small>${buttons}
 <div class="sideend">${btn(p.noExternal ? "资料隐私 · 已限制外发" : "资料隐私", "privacy", "nav", "shield-check")}${btn("AI 模型设置", "model:open", "nav", "sparkles")}${suite ? btn(app.id === "bridge" ? "进入 Fieldbrief" : "进入 PoC Bridge", "other", "nav", "arrow-right-left") : ""}${btn("使用指南", "help", "nav", "circle-help")}
 <button class="identity" data-a="go:config">${avatar(who())}<span>${h(who())}<small>${Team.online ? { viewer: "只读成员", member: "团队成员", admin: "团队管理员" }[Team.user.role] : "个人工作区"}</small></span>${icon("chevron-right", 15)}</button></div></aside>
 <div class="workspace"><header><div class="row">${ib("menu", "mobile", "菜单")}<span class="crumb">${icon("folder-kanban", 16)} ${h(cut(p.client || p.name, 20))} ${icon("chevron-right", 14)}</span><b>${h(current[1])}</b></div>
 <div class="row">${chip(Team.online ? "团队版 · v" + Team.version : Team.persist ? "本地自动保存" : "仅本次会话 · 请备份", Team.persist ? "gray" : "amber")}${ib("search", "jump", "查找项目内容")}${ib("download", "backup", "备份工作区")}${btn("新建项目", "new", "primary", "plus")}</div></header>
 ${demoNotice()}<main>${tab === "log" ? base("操作记录", "本项目的近期操作。整个工作区保留最近 500 条记录。", Team.online ? btn("查看版本", "versions", "", "history") : "") + panel("", renderLog(db.log.filter((e) => e.id === p.id))) : tab === "config" ? settings() : app.view(tab, p)}</main></div>`;
}
function settings() {
  return (
    base("工作区设置", "备份项目、管理成员或连接自己的模型。", btn("AI 模型设置","model:open","","sparkles")) +
    `<div class="two">${panel("项目与备份", `<div class="pad stack">${note("当前共 " + db.projects.length + " 个项目。备份中包含原始资料和复核记录，文件未加密，请勿上传至公开仓库。")}${row(btn("项目列表", "projects", "", "folder"), btn("修改项目信息", "projectEdit", "", "pencil"))}${row(btn("备份全部", "backup", "", "download"), btn("从备份恢复", "restore", "", "upload"))}</div>`)}${panel("成员与版本", `<div class="pad stack">${Team.online ? row(btn("成员", "users"), btn("版本记录", "versions"), Team.user.role === "admin" ? btn("操作日志", "audit") : "", btn("退出登录", "logout")) : note("单文件版保存到浏览器，仅供个人使用。源码包支持账号登录、只读角色、多人交接、历史版本恢复与并发冲突保护。") + btn("设置本地署名", "localUser")}</div>`)}</div>`
  );
}
function login() {
  closeModal();
  $("#app").innerHTML =
    `<section class="login stack"><div class="brand">${logo()}</div><h2>登录团队工作区</h2><form class="stack" id="auth">${input("账号", "name")}${input("密码", "password", "", "password")}<button class="bt primary">登录</button></form><small>通过本地服务的 user 命令建立账号。</small></section>`;
}
function actionPrivacy() {
  const p = proj();
  return modal("资料隐私 · 当前项目",
    note(p.noExternal ? "已限制外发。本项目不能新建联网调研、发送录音或调用外部模型。" :
      "每次调用前核对授权、接收方和发送内容。客户不允许外发时，请开启限制。") +
    '<label class="accept"><input type="checkbox" name="noExternal" ' + (p.noExternal ? 'checked' : '') + '>限制本项目向外部 AI 和搜索服务发送资料</label>' +
    "<p>拜访前先约定记录方式、用途、可见人员和保留期限。未经许可请勿录音。客户要求保密时，使用项目代号和角色称谓，只记录必要的流程与验收条件。</p>" +
    "<p>" + (Team.online ? "这是团队工作区。项目成员可读，历史版本保存在团队服务。" :
      "个人版资料保存在本浏览器中。共用设备请改用受控环境，避免录入敏感信息。") +
    "此设置约束当前页面发起的新调用，不能撤回已发出的资料，也不限制手工导出、工作区同步或同事另开的旧页面。备份和工作簿未加密。</p>" +
    "<small>如需清除模型密钥，请在 AI 模型设置中操作。公开演示始终禁用模型调用。</small>",
    "保存隐私设置", v => {
      if (proj() !== p) throw Error("已切换项目，请重新设置。");
      if (p.noExternal && !v.noExternal && !confirm("允许本项目按次申请调用模型或搜索服务？保存不会自动发送资料。")) return;
      return change("更新项目外发限制", d=>{d.noExternal=!!v.noExternal;});
    });
}
const commonProject = (p = {}) =>
  input("项目名称", "name", p.name, "text", 'maxlength="80"') +
  columns(
    input("客户或部门", "client", p.client),
    input("负责人", "owner", p.owner || who()),
  );
function validated(data) {
  if (
    data?.type !== app.id + "-v2" ||
    !Array.isArray(data.projects) ||
    !data.projects.length ||
    !Array.isArray(data.log)
  )
    throw Error("请选择本工作台的 v2 备份");
  if (
    data.log.some(
      (e) => !e || typeof e.name !== "string" || typeof e.text !== "string",
    )
  )
    throw Error("日志格式无效");
  data.projects.forEach((p) => {
    if (
      !p?.name ||
      !p.id ||
      !["id", "client", "name", "owner"].every(
        (k) => typeof p[k] === "string",
      ) ||
      !Array.isArray(p.advice)
    )
      throw Error("无效项目");
    if (p.noExternal !== undefined && typeof p.noExternal !== "boolean") throw Error("请核对项目隐私设置。");
    app.validate(p);
  });
  return data;
}
async function loadApp(id, select = 0) {
  app = id === "bridge" ? Bridge : Field;
  document.body.dataset.mode = id;
  document.title = app.brand + " · 售前工作台";
  if (!(await Team.open(id))) return login();
  const data = await Team.load();
  db = data
    ? validated(data)
    : { type: id + "-v2", projects: app.seed(), log: [] };
  if (!data && Team.user.role !== "viewer") {
    try {
      await Team.write(db, "初始化演练工作区");
    } catch (e) {
      if (e.status !== 409) throw e;
      db = validated(await Team.load());
    }
  }
  index = select < db.projects.length ? select : 0;
  go();
}
function restore(data) {
  validated(data);
  modal(
    "替换工作区",
    note(
      "将用所选版本的 " +
        data.projects.length +
        " 个项目覆盖当前全部资料。请先备份，并确认文件可信。",
      "amber",
    ),
    "确认恢复",
    () =>
      change(
        "恢复工作区版本",
        (_, d) => Object.assign(d, data),
        app.nav[0][0],
        0,
      ),
  );
}
async function action(a) {
  const [cmd, x, y, z] = a.split(":"),
    p = proj();
  switch (cmd) {
    case "privacy": return actionPrivacy();
    case "model":
      if (x === "open") return ModelUI.open();
      return;
    case "tour":
      return modal(
        "用一次验收决策体验两个工作台",
        note(
          "模拟客户希望用知识库协助售后人员。检索命中率要达到 90%，同时不允许暴露跨部门资料。",
        ) +
          "<article><b>01　拿到可验收的条件</b><p>客户访谈里有 2 项已确认，3 项待澄清。下载拜访提纲，看看如何从一张工单追问到检索效果和资料权限。</p></article>" +
          "<article><b>02　比较两套方案</b><p>在方案设计中点「本地生成方案」。如果两套都满分，核对它们各自的技术边界。保存后，选一套发起 PoC。</p></article>" +
          "<article><b>03　实测 20 道题</b><p>在 PoC Bridge 的「搜索结果测试」运行演练首测并登记，再运行复测。比较第 7 题返回的文档，核对权限风险。</p></article>" +
          "<article><b>04　界定可承诺的范围</b><p>到「PoC 验证报告」单选检索项并下载 PPT，再全选下载 PDF。检索达标后，能否承诺代理商看不到内部折扣？</p></article>" +
          row(btn("准备客户访谈", "go:meet", "light"),btn("用已确认需求设计方案", "go:design", "primary", "arrow-right")),
      );
    case "mobile":
      document.body.classList.toggle("mobile");
      return;
    case "other":
      closeModal();
      return loadApp(app.id === "bridge" ? "field" : "bridge");
    case "close":
      return closeModal();
    case "go":
      return go(x);
    case "reload":
      return loadApp(app.id, index);
    case "filter":
      filter = x;
      return render();
    case "projects":
      return modal(
        "所有项目",
        db.projects
          .map(
            (o, i) =>
              `<button type="button" class="choice" data-a="select:${i}"><div><b>${h(o.name)}</b><small>${h(o.client)} · ${h(o.owner)}</small></div>${i === index ? chip("当前", "green") : icon("chevron-right")}</button>`,
          )
          .join("") + btn("新建项目", "new", "primary", "plus"),
      );
    case "select":
      index = Number(x);
      return go();
    case "projectEdit":
      return modal("修改项目", commonProject(p), "保存", (v) =>
        change("更新项目资料", (d) => {
          if (d.sign && Object.keys(v).some((k) => d[k] !== v[k])) d.sign = null;
          Object.assign(d, v);
        }),
      );
    case "localUser":
      return modal("本地署名", input("姓名", "name", who()), "保存", (v) => {
        localStorage.setItem("presale.user", v.name);
        Team.user.name = v.name;
        closeModal();
        render();
      });
    case "backup":
      return save(app.id + "-工作区-" + day() + ".json", db);
    case "restore":
      return jsonFile(restore);
    case "logout":
      await Team.api("logout", {});
      db = null;
      return login();
    case "audit": {
      const res = await Team.api("audit");
      return modal(
        "团队操作日志",
        res.items
          .map((o) => row(chip(o.action), h(o.name), h(fmt(o.time))))
          .join("") || empty("暂无日志"),
      );
    }
    case "versions": {
      const res = await Team.api("history");
      return modal(
        "团队版本",
        res.items
          .map((o) =>
            row(
              chip("v" + o.version),
              `<div>${h(o.note)}<small>${h(o.name)} · ${h(fmt(o.time))}</small></div>`,
              btn("恢复", "revision:" + o.version, "push"),
            ),
          )
          .join(""),
      );
    }
    case "revision":
      return restore((await Team.api("history/" + x)).data);
    case "users":
      return modal(
        "工作区成员",
        (await Team.api("users")).items
          .map((o) => row(avatar(o.name), h(o.name), chip(o.role)))
          .join(""),
      );
    case "jump": {
      modal(
        "搜索当前项目",
        input("关键词", "q", "", "search") + '<div id="results"></div>',
      );
      const el = $("#pop input");
      el.oninput = () => {
        $("#results").innerHTML =
          app
            .search(p)
            .filter(([name]) =>
              name.toLowerCase().includes(el.value.toLowerCase()),
            )
            .slice(0, 50)
            .map(([label, key]) => btn(cut(label, 65), key, "nav", "search"))
            .join("") || empty("没有匹配内容");
      };
      el.oninput();
      el.focus();
      return;
    }
    case "help":
      return modal(
        "使用指南",
        app.help +
          note(
            "切换项目可新建独立业务案例。使用右上角下载按钮备份。演练数据请勿当作客户真实情况。",
          ) +
          btn("前往工作区设置", "go:config", "", "settings"),
      );
    case "book": {
      const info = {
        name: "项目概览",
        rows: [
          ["交付说明", "内容"],
          ["客户", p.client],
          ["项目", p.name],
          ["项目负责人", p.owner],
          ["工作台", app.brand],
          ["生成时间（UTC）", now()],
          ["导出人", who()],
          [
            "资料属性",
            p.demo
              ? "演练数据，访谈、成本和测试均为合成示例，仅用于演示。"
              : "项目工作底稿，请核查资料权限后交付。",
          ],
          ...app
            .report(p)
            .split("\n")
            .filter((line) => line.trim())
            .slice(0, 6)
            .map((line) => ["摘要", line.replace(/^#+ /, "")]),
        ],
      };
      return save(p.name + ".xlsx", OfficeIO.xlsx([info, ...app.sheets(p)]));
    }
    case "md":
      return save(p.name + ".md", app.report(p));
    case "print":
      return window.print();
    case "advisor":
      return modal(
        "AI 辅助复核",
        note(
          "导出包包含当前原文，请仅处理已获授权的资料。默认本地规则，模型模式需另行启动。",
        ) +
          `<p>用源码包内的 analyst.py 生成建议。可选本机 Ollama 或百炼。模型不能确认客户需求、签核证据或修改测试结果。</p><pre>python analyst.py request.json --out suggestions.json</pre>` +
          row(
            btn("导出输入", "advout", "", "file-output"),
            btn("导入建议", "advin", "", "file-input"),
          ) +
          (p.advice || [])
            .map(
              (t) =>
                `<article><b>${h(t.question)}</b><blockquote>${h(t.id + " · " + t.quote)}</blockquote>${h(t.reason)}<p>${h(t.criterion)}</p></article>`,
            )
            .join(""),
      );
    case "advout": {
      const data = app.request(p);
      if (!data.items.length || data.items.length > 100)
        throw Error("一次可复核 1 至 100 条。请先录入材料或拆分项目。");
      return save("request.json", data);
    }
    case "advin":
      return jsonFile(async (j) => {
        const expected = app.request(p);
        if (
          j.task !== expected.task ||
          j.type !== expected.type ||
          j.goal !== expected.goal ||
          JSON.stringify(j.items) !== JSON.stringify(expected.items) ||
          !Array.isArray(j.suggestions) ||
          !j.suggestions.every(
            (t) =>
              t.quote?.trim() &&
              expected.items.some(
                (r) => r.id === t.id && r.text.includes(t.quote),
              ),
          )
        )
          throw Error("建议与当前项目原文不一致，请重新导出");
        if (
          await change(
            "登记辅助建议 " + j.suggestions.length + " 条",
            (d) => (d.advice = j.suggestions),
          )
        )
          return action("advisor");
      });
    default:
      return app.act(cmd, x, y, z, p);
  }
}
document.addEventListener("click", (ev) => {
  const target = ev.target.closest("[data-a]");
  if (target && !submitting) run(() => action(target.dataset.a));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.tagName === "TR") e.target.click();
  if (e.key === "Escape") document.body.classList.remove("mobile");
  if ((e.ctrlKey || e.metaKey) && e.key === "k" && db) {
    e.preventDefault();
    run(() => action("jump"));
  }
});
document.addEventListener("submit", (ev) => {
  ev.preventDefault();
  if (submitting) return;
  const f = ev.target,
    v = Object.fromEntries(
      [...new FormData(f)].map(([k, x]) => [
        k,
        typeof x === "string" ? x.trim() : x,
      ]),
    );
  if ([...f.querySelectorAll("[required]")].some((o) => !v[o.name]))
    return toast("必填内容不能为空");
  submitting = true;
  run(async () => {
    if (f.id === "auth") {
      await Team.api("login", v);
      await loadApp(app.id);
    } else if (f.id === "dialogform" && submitFn) await submitFn(v);
  }).finally(() => (submitting = false));
});
$("#pop").addEventListener("cancel", () => {
  submitFn = null;
});
const startProduct = demoRepo && new URLSearchParams(location.search).get("product") === "poc"
  ? "bridge" : document.body.dataset.mode;
run(() => loadApp(startProduct));
document.addEventListener("submit", (e) => {
  if (e.target.id === "searchDocs") {
    query = new FormData(e.target).get("keywords").trim();
    render();
  }
});
document.addEventListener("click", (e) => {
  if (
    !e.target.closest("button,aside") &&
    document.body.classList.contains("mobile")
  )
    document.body.classList.remove("mobile");
});
