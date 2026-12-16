// 汇报和预览共用同一份项目快照。仅提取汇报所需字段，不打包原始资料、日志、用例或证据位置。
const Briefing = (() => {
  const mime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  const safe = (value, fallback = "待补充") => {
    if (Number.isFinite(value)) return String(value);
    if (typeof value !== "string") return fallback;
    const s = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\uD800-\uDFFF\uFFFE\uFFFF]/gu, "")
      .replace(/\s+/g, " ").trim();
    // 对可能粘贴到可见字段的凭证、连接串和内部路径，整段隐藏，避免只遮住前缀。
    if (/(:\/\/|www\.|\/Users\/|\/home\/|[A-Z]:\\|(?:Bearer|Basic)\s+\S+|sk-[\w-]{8,}|AKIA[A-Z0-9]{16}|PRIVATE KEY|(?:api[ _-]?key|access[ _-]?key|secret|password|token|authorization|cookie|密码|密钥|令牌|口令)\s*["']?\s*[=:：]\s*\S+)/i.test(s))
      return "内容已隐藏";
    return s.replace(/[\w.+-]{1,64}@[\w.-]{1,253}\.[a-z]{2,}/gi, "〔邮箱〕")
      .replace(/\b\d{17}[\dXx]\b/g, "〔证件号〕")
      .replace(/(?:\+?86[- ]?)?\b1[3-9]\d[- ]?\d{4}[- ]?\d{4}\b/g, "〔手机号〕") || fallback;
  };
  const solutionTitle = p => "方案 v" + p.solution.version +
    (p.supersededBy ? "（历史版本，已有 v" + p.supersededBy + "）" : "") + " · " + safe(p.solution.name);
  const products = p => p.solution && !p.partial ? p.solution.components.map(s=>safe(s)).join("、") : "";
  const method = r => safe(r.method, {
    "性能":"采集同等负载下的请求明细，统计响应耗时、错误率和样本量。",
    "检索":"逐题比对命中结果与禁用清单，统计命中率和越权题数。",
    "功能":"按验收条件执行操作，人工核对并记录实际结果。",
  }[r.type]);
  // 按字宽裁切，保留完整 Unicode 码点，控制预览和 PowerPoint 的行长。
  function fit(s, max) {
    let used = 0, out = "";
    for (const c of s) {
      used += /[\x20-\x7e]/.test(c) ? 0.66 : 1.05;
      if (used > max) return out + "…";
      out += c;
    }
    return out;
  }
  const field = (v, max, fallback) => fit(safe(v, fallback), max);
  const number = (n) => Number.isFinite(n) ? String(+n.toFixed(4)) : "—";
  const percent = (n) => Number.isFinite(n) ? number(n) + "%" : "—";
  const current = (r) => Bridge.status(r) === "待澄清" ? null : r.runs.findLast((t) => t.ver === r.ver);
  const name = (r) => field(r.key, 8) + "  ·  v" + number(r.ver) + "   " + field(r.title, 23);
  const state = (r) => field(Bridge.status(r), 6);
  const priority = (r) => r.priority === "必须" ? "必须" : "建议";
  function measurement(r) {
    const run = current(r), g = r.gate, k = r.rankGate;
    const item = {head: name(r), status: typeof Delivery === "undefined" ? state(r) : Delivery.verdict(r)};
    if (r.type === "性能") {
      const m = run?.result;
      if (m) item.metrics = [
        ["P95 响应时间", number(m.p95) + " ms", "上限 " + number(g.p95Ms) + " ms"],
        ["错误率", percent(m.errorPct), "上限 " + percent(g.maxErrorPct)],
        ["有效请求", number(m.n) + " 条", "至少 " + number(g.minSamples) + " 条"],
      ];
      item.detail = "门槛    P95 ≤ " + number(g.p95Ms) + " ms    ·    错误率 ≤ " + percent(g.maxErrorPct) + "    ·    至少 " + number(g.minSamples) + " 条";
      item.note = m ? "实测    P95 " + number(m.p95) + " ms    ·    错误率 " + percent(m.errorPct) + "    ·    有效 " + number(m.n) + " 条" : "";
    } else {
      const m = run?.ranking;
      if (m) item.metrics = [
        ["前 " + number(k.k) + " 条命中率", percent(m.hitPct), "至少 " + percent(k.minHitPct)],
        ["暴露禁用文档", number(m.leaks) + " 题", "应为零，权限题 " + number(m.negatives) + " 题"],
        ["有效题目", number(m.n) + " 题", "至少 " + number(k.minSamples) + " 题"],
      ];
      item.detail = "前 " + number(k.k) + " 条命中率 ≥ " + percent(k.minHitPct) + "    ·    至少 " + number(k.minSamples) + " 题    ·    不得返回禁用文档";
      item.note = m ? "实测    命中率 " + percent(m.hitPct) + "    ·    权限题 " + number(m.negatives) + " / " + number(m.n) + " 题    ·    越权 " + number(m.leaks) + " 题" : "";
    }
    if (!item.note) item.note = state(r) === "待澄清" ? "先核对验收条件，已有结果暂不采信。" : "当前版本尚无可用的测量结果。";
    return item;
  }
  function action(r) {
    const s = state(r);
    if (s === "待澄清") return "与客户确认验收条件和门槛，再安排验证。";
    if (typeof r.plan === "string" && r.plan.trim()) return field(r.plan, 49);
    if (s === "待核查") return "核对样本与证据，补齐缺失记录后重新判定。";
    if (r.type === "性能") return "在同等负载下采集请求明细，复核 P95、错误率与样本量。";
    if (r.type === "检索") return "复查未命中和越权的题目，用同一套题和禁用清单重测。";
    return s === "未通过" ? "复现差异并修复，按原验收条件回归，补充证据。" : "按验收条件执行测试，记录实际结果与证据。";
  }
  function slides(p) {
    const d = Bridge.decision(p), rows = p.rows, pages = [];
    const badge = p.demo ? "合成演练  ·  不用于客户签收" : p.sign ? "内部已复核  ·  待客户签收" : "草稿  ·  待内部复核与客户签收";
    const label = badge + (p.scopeLabel ? "  ·  " + field(p.scopeLabel, 14) : "");
    const recommendation = typeof Delivery !== "undefined" ? Delivery.conclusion(p) : d.headline;
    function page(title, subtitle, items, kind = "list") {
      const lines = items.map((i) => [i.head, i.status, i.detail, i.note].filter(Boolean).join("  ·  "));
      pages.push({title, subtitle, lines, label, kind, items});
    }
    function section(title, subtitle, items) {
      for (let i = 0; i < items.length; i += 3) {
        const suffix = items.length > 3 ? "    " + (1 + i / 3) + " / " + Math.ceil(items.length / 3) : "";
        page(title + suffix, subtitle, items.slice(i, i + 3));
      }
    }
    const todo = !rows.length ? "先与客户约定验收范围、验收条件和负责人。"
      : p.partial ? "仅评估所选需求，不代表整个项目。请结合完整验证范围作决策。"
      : d.pending.length ? "优先处理必须项，复测通过后再评估交付。"
      : d.open.length ? "与客户逐项确认剩余风险、责任人和处理时间。"
      : p.sign ? "提交验证结果与证据，等待客户签收。" : "安排内部复核，再请客户核对结果并签收。";
    const first = d.pending[0] || d.open[0];
    const focus = first ? "优先处理  " + field(first.key, 8) + "  " + field(first.title, 19) + "  ·  " + field(first.owner, 8, "待分派") : "";
    const must = rows.filter((r) => r.priority === "必须").length;
    page(field(p.name, 22, "未命名项目"), p.solution ? fit(solutionTitle(p), 49) :
      field(p.client, 20, "客户待定") + "    /    项目负责人  " + field(p.owner, 12, "待指定"), [
      {head: recommendation, detail: todo, note: focus},
      {head: "已通过  " + d.passed + " / " + rows.length, detail: "必须项待处理  " + d.pending.length + " / " + must + "    ·    建议项待处理  " + (d.open.length - d.pending.length)},
    ], "cover");
    if (!rows.length) return pages;
    if (p.aiSummary) {
      // 每个文本框留出至少四个汉字的字宽余量，避免中文或长英文在导出时被截断。
      const chars = Array.from(safe(p.aiSummary));
      const lines = [];
      for (let i = 0; i < chars.length; i+=40) lines.push(chars.slice(i,i+40).join(""));
      const blocks = [];
      for (let i=0; i<lines.length; i+=2)
        blocks.push({head: "", detail:lines[i], note:lines[i+1] || ""});
      section("验证摘要", "AI 辅助整理，经报告编写人选用。每项结论以实测记录为准。", blocks);
    }
    const outcome = r => typeof Delivery === "undefined" ? state(r) : Delivery.verdict(r);
    if (p.solution) {
      const components = products(p);
      section("实施方式与验证方法", components ? "产品与服务    " + fit(components, 42)
        : "仅列出本次验证的需求。范围外的能力需要另行验证。", rows.map(r => ({
        head:name(r), status:priority(r),
        detail:"实施方式    " + field(Bridge.planItem(p, r)?.approach, 42, "本地补充需求，未关联原方案"),
        note:"验证方法    " + fit(method(r), 42),
      })));
    }
    const access = r => /权限|隔离|越权|访问控制|撤权|无权|鉴权|拒绝访问/.test([r.title, r.topic, r.standard].join(" "));
    const functional = rows.filter(r=>r.type === "功能");
    function evidence(r) {
      const t = current(r);
      if (!t) return state(r) === "待澄清" ? "验收条件待客户确认，暂不采用已有结果。" : "当前版本尚未测试。";
      return "实测    " + field(t.observed, 39, "未填写观察记录");
    }
    for (const restricted of [false,true]) {
      const list = functional.filter(r=>access(r) === restricted);
      if (!list.length) continue;
      section(restricted ? "访问权限验证" : "功能验证", "按当前版本最后一轮记录判断。完整条件和实测记录见验证报告。", list.map(r=>({
        head:name(r), status:outcome(r),
        detail:"条件    " + field(r.standard,45,"待补充"),
        note: priority(r) + "    /    " + evidence(r),
      })));
    }
    const perf = rows.filter((r) => r.type === "性能");
    if (perf.length) section("性能验证", "P95 是 95% 的请求在此时间内完成。结合样本量和错误率判断是否达标。", perf.map(measurement));
    const rank = rows.filter((r) => r.type === "检索");
    if (rank.length) section("检索与权限验证", "命中率统计前几条是否找到目标文档。所有返回结果都要检查越权。", rank.map(measurement));
    const open = [...d.pending, ...d.open.filter((r) => r.priority !== "必须")];
    if (open.length) {
      section("后续安排", "必须项优先。处理完成后，用相同条件复测并更新验证记录。", open.map((r) => ({
        head: name(r), status: state(r), detail: action(r),
        note: priority(r) + "    /    负责人  " + field(r.owner, 12, "待指定") + "    /    截止  " + field(r.due, 12, "待定"),
      })));
    }
    const next = [];
    const noScope = [!perf.length && "性能", !rank.length && !functional.some(access) && "访问权限"].filter(Boolean);
    if (!p.partial && noScope.length) next.push({head: "范围提示", detail: "未单独识别" + noScope.join("及") + "验证项，请确认本次是否需要覆盖。"});
    next.push({head: p.demo ? "演练边界" : "签收边界", detail: p.demo ? "本项目使用合成数据，仅用于流程演练。"
      : p.sign ? "已完成内部复核，仍需客户按约定流程确认。" : "本次汇报为内部草稿，仍需复核和客户签收。"});
    if (!p.partial && (noScope.length || !open.length)) page("验收前需确认的事项", "结论仅适用于当前版本。验收条件调整后，请按新版本重新验证。", next);
    return pages;
  }

  // 原生 PresentationML。使用 960 × 540 磅的宽屏画布，每行文字可独立编辑。
  const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const ns = ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="' + drawing + '" xmlns:r="' + rel + '"';
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  const fill = (color) => '<a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>';
  const fonts = '<a:latin typeface="Arial"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface="Arial"/>';
  const tree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const override = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
  function slideXml(page, index, count) {
    const cover = page.kind === "cover", ink = cover ? "FFFFFF" : "112D42";
    const subtle = cover ? "C1D4E2" : "435F74", accent = cover ? "70E0C6" : "007568";
    let shapes = "", id = 1;
    function box(x, y, w, h, text, size, color, bold = false, right = false) {
      const props = '<p:nvSpPr><p:cNvPr id="' + (++id) + '" name="Text ' + id + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>';
      const geometry = '<a:xfrm><a:off x="' + x*12700 + '" y="' + y*12700 + '"/><a:ext cx="' + w*12700 + '" cy="' + h*12700 + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
      const r = '<a:rPr lang="zh-CN" sz="' + size*100 + '" b="' + (bold ? 1 : 0) + '">' + fill(color) + fonts + '</a:rPr>';
      const paragraph = '<a:p><a:pPr algn="' + (right ? "r" : "l") + '"/><a:r>' + r + '<a:t>' + esc(fit(text, w / size - 1)) + '</a:t></a:r></a:p>';
      shapes += '<p:sp>' + props + '<p:spPr>' + geometry + '<a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/><a:lstStyle/>' + paragraph + '</p:txBody></p:sp>';
    }
    box(46, 21, 322, 26, "PoC Bridge    /    PoC 验证报告", 15, accent, true);
    box(376, 21, 538, 26, page.label, 15, cover ? "FFCC82" : "945200", true, true);
    box(46, cover ? 73 : 55, 868, 52, page.title, cover ? 34 : 30, ink, true);
    box(46, cover ? 129 : 107, 868, 28, page.subtitle, 16, subtle);
    if (cover) {
      const [decision, stats] = page.items;
      box(46, 202, 868, 66, decision.head, 43, accent, true);
      box(46, 271, 868, 36, decision.detail, 21, ink);
      if (decision.note) box(46, 310, 868, 32, decision.note, 17, subtle);
      box(46, 367, 868, 45, stats.head, 27, ink, true);
      box(46, 414, 868, 30, stats.detail, 17, subtle);
    } else if (page.items.length === 1 && page.items[0].metrics) {
      const item = page.items[0];
      const color = ["通过","可行"].includes(item.status) ? accent : ["未通过","未达标"].includes(item.status) ? "B53335" : "945200";
      box(46, 165, 713, 36, item.head, 21, ink, true);
      box(764, 165, 150, 36, item.status, 20, color, true, true);
      item.metrics.forEach(([key, value, target], i) => {
        const x = 46 + i * 294;
        box(x, 243, 278, 30, key, 17, subtle);
        box(x, 276, 278, 47, value, value.length > 10 ? 21 : 30, ink, true);
        box(x, 330, 278, 30, target, 16, subtle);
      });
      box(46, 410, 868, 32, ["通过","可行"].includes(item.status) ? "本项达到约定门槛。整体交付还需结合其他验收项判断。" : "请按约定范围核对样本、异常记录和未达标的指标。", 17, color);
    } else {
      page.items.forEach((item, i) => {
        const y = (page.items.length === 3 ? 151 : 169) + i * (page.items.length === 3 ? 112 : 134);
        box(46, y, 713, 31, item.head, 19, ink, true);
        if (item.status) {
          const color = ["通过","可行"].includes(item.status) ? accent : ["未通过","未达标"].includes(item.status) ? "B53335" : "945200";
          box(764, y, 150, 31, item.status, 18, color, true, true);
        }
        box(46, y + 32, 868, 29, item.detail, 16, ink);
        if (item.note) box(46, y + 62, 868, 28, item.note, 15, subtle);
      });
    }
    const pageNo = (n) => String(n).padStart(2, "0");
    box(46, 495, 690, 24, "只展示本次范围的当前结果    /    详情见 PoC 验证报告", 13, subtle);
    box(745, 495, 169, 24, pageNo(index + 1) + "  /  " + pageNo(count), 14, subtle, true, true);
    return '<p:sld' + ns + '><p:cSld><p:bg><p:bgPr>' + fill(cover ? "112D42" : "FAFCFE") + '</p:bgPr></p:bg>' + tree + shapes + '</p:spTree></p:cSld>' + override + '</p:sld>';
  }

  function themeXml() {
    const colors = {dk1:"112D42", lt1:"FFFFFF", dk2:"435F74", lt2:"FAFCFE", accent1:"007568", accent2:"945200", accent3:"B53335", accent4:"70E0C6", accent5:"C1D4E2", accent6:"FFCC82", hlink:"0067AA", folHlink:"754794"};
    const scheme = Object.entries(colors).map(([key,c]) => '<a:' + key + '><a:srgbClr val="' + c + '"/></a:' + key + '>').join("");
    const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
    const line = [6350,12700,19050].map((w) => '<a:ln w="' + w + '">' + solid + '</a:ln>').join("");
    return '<a:theme xmlns:a="' + drawing + '" name="PoC Bridge"><a:themeElements><a:clrScheme name="Bridge">' + scheme + '</a:clrScheme>' +
      '<a:fontScheme name="Bridge"><a:majorFont>' + fonts + '</a:majorFont><a:minorFont>' + fonts + '</a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="Bridge"><a:fillStyleLst>' + solid.repeat(3) + '</a:fillStyleLst><a:lnStyleLst>' + line + '</a:lnStyleLst>' +
      '<a:effectStyleLst>' + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) + '</a:effectStyleLst><a:bgFillStyleLst>' + solid.repeat(3) + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  }

  function pptx(p) {
    const pages = slides(p), parts = [], types = [];
    const add = (path, content, kind) => {
      parts.push([path, decl + content]);
      if (kind) types.push('<Override PartName="/' + path + '" ContentType="application/vnd.openxmlformats-officedocument.' + kind + '+xml"/>');
    };
    function relationships(path, links) {
      const data = links.map(([kind,target], i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' + kind + '" Target="' + target + '"/>').join("");
      add(path, '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + data + '</Relationships>');
    }
    relationships("_rels/.rels", [["officeDocument", "ppt/presentation.xml"]]);
    const ids = pages.map((_, i) => '<p:sldId id="' + (256+i) + '" r:id="rId' + (2+i) + '"/>').join("");
    add("ppt/presentation.xml", '<p:presentation' + ns + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      '<p:sldIdLst>' + ids + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>', "presentationml.presentation.main");
    relationships("ppt/_rels/presentation.xml.rels", [["slideMaster","slideMasters/slideMaster1.xml"], ...pages.map((_,i) => ["slide","slides/slide" + (i+1) + ".xml"])]);
    const empty = '<p:cSld>' + tree + '</p:spTree></p:cSld>';
    const layoutLink = ["slideLayout", "../slideLayouts/slideLayout1.xml"];
    add("ppt/slideMasters/slideMaster1.xml", '<p:sldMaster' + ns + '>' + empty +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>', "presentationml.slideMaster");
    relationships("ppt/slideMasters/_rels/slideMaster1.xml.rels", [layoutLink, ["theme","../theme/theme1.xml"]]);
    add("ppt/slideLayouts/slideLayout1.xml", '<p:sldLayout' + ns + ' type="blank" preserve="1">' + empty + override + '</p:sldLayout>', "presentationml.slideLayout");
    relationships("ppt/slideLayouts/_rels/slideLayout1.xml.rels", [["slideMaster","../slideMasters/slideMaster1.xml"]]);
    add("ppt/theme/theme1.xml", themeXml(), "theme");
    pages.forEach((page, i) => {
      const path = "slide" + (i+1) + ".xml";
      add("ppt/slides/" + path, slideXml(page, i, pages.length), "presentationml.slide");
      relationships("ppt/slides/_rels/" + path + ".rels", [layoutLink]);
    });
    add("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + types.join("") + '</Types>');
    return OfficeIO.zipBlob(parts, mime);
  }
  return { slides, pptx, safe, solutionTitle, products, method };
})();
