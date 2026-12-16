// 独立离线导出。浏览器以本机中文字体排版，逐页生成 216 dpi 的 A4 图像。
// 只绘制本次选中的验收项，避免把界面控件、内部记录和历史轮次带进客户报告。
const ReportPDF = (() => {
  const W = 595, H = 842, SCALE = 3, MAX_PAGES = 100;
  const L = 42, R = W - L, WIDTH = R - L, START = 66, BOTTOM = H - 66;
  const ink = "#163347", muted = "#506779", green = "#006c60", amber = "#984710";
  const paper = "#ffffff", edge = "#cbd9df";
  const family = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif';
  const font = (size, bold) => (bold ? "600 " : "400 ") + size + "px " + family;
  const safe = (value, fallback = "待补充") => Briefing.safe(value, fallback);
  const num = n => Number.isFinite(n) ? String(+n.toFixed(4)) : "—";
  const percent = n => Number.isFinite(n) ? num(n) + "%" : "—";
  const tooLong = () => Error("报告过长，请分批勾选需求后再导出 PDF。");
  function localDate(at) {
    const d = new Date(at);
    return !at || !Number.isFinite(+d) ? "" :
      new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function observation(t, status) {
    if (!t) return status === "待澄清"
      ? "先与客户确认验收条件，暂不采用已有结果。" : "当前版本尚未执行验证。";
    const m = t.result, k = t.ranking;
    if (m) return "有效请求 " + num(m.n) + " 条，P95 响应时间 " + num(m.p95) +
      " ms，失败 " + num(m.failed) + " 条，错误率 " + percent(m.errorPct) + "。";
    if (k) return "共 " + num(k.n) + " 题，命中 " + num(k.hits) + " 题，命中率 " +
      percent(k.hitPct) + "。其中 " + num(k.negatives) + " 题设置了禁用文档，" +
      num(k.leaks) + " 题返回了禁用文档。";
    return safe(t.observed, "未填写观察记录");
  }
  const actions = {
    "待澄清": "核对验收范围并取得客户确认。",
    "待核查": "补齐样本或证据后重新核查。",
    "未通过": "安排整改，按本版条件复测并提交证据。",
    "待验证": "执行验证并登记实测结果。",
  };

  // 一次生成全部绘制指令，保证异步编码期间即使用户切换项目也不会混入新数据。
  function layout(p, ctx) {
    const d = Bridge.decision(p), pages = [];
    const label = p.demo ? "合成演练 · 不用于客户签收" :
      p.sign ? "内部已复核 · 待客户签收" : "草稿 · 待内部复核与客户签收";
    const scope = safe(p.scopeLabel, "验证范围共 " + p.rows.length + " 项");
    const date = day();
    let page, y, charCount = 0;
    function wrap(text, width, size, bold = false) {
      charCount += text.length;
      if (charCount > 250000) throw tooLong();
      ctx.font = font(size, bold);
      const lines = [], chars = Array.from(text);
      // 二分查找下一个行尾。限制每次测量的长度，兼容超长连续英文与中文。
      for (let start = 0; start < chars.length;) {
        let lo = start, hi = Math.min(start + 256, chars.length);
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          const part = chars.slice(start, mid).join("");
          if (ctx.measureText(part).width <= width - 1) lo = mid;
          else hi = mid - 1;
        }
        if (lo === start) throw Error("当前浏览器无法排版报告文字，请换用新版浏览器。");
        let end = lo;
        if (lo < chars.length) {
          // 避免拆分短英文单词或数字，防止常见标点悬在下一行行首。
          if (/[A-Za-z0-9]/.test(chars[lo])) {
            while (end > start && /[A-Za-z0-9._-]/.test(chars[end - 1])) end--;
            if (end === start || lo - end > 15) end = lo;
          }
          if (end > start + 1 && /[，。！？、；：）”】%]/.test(chars[end])) end--;
        }
        lines.push(chars.slice(start, end).join("").trimEnd());
        start = end;
        while (chars[start] === " ") start++;
      }
      return lines;
    }
    const text = (value, x, top, size, color = ink, bold = false, right = false) =>
      page.push({value, x, top, size, color, bold, right});
    const rect = (x, top, w, h, color) => page.push({x, top, w, h, color});
    function nextPage() {
      if (pages.length >= MAX_PAGES) throw tooLong();
      pages.push(page = []);
      rect(L, 27, 4, 15, green);
      text("PoC 验证报告", L + 11, 26, 12, green, true);
      text(label, R, 27, 10, muted, false, true);
      rect(L, 51, WIDTH, .75, edge);
      y = START;
    }
    function need(height) {
      if (y + height > BOTTOM) nextPage();
    }
    function paragraph(value, size, line, color, bold = false) {
      for (const str of wrap(value, WIDTH, size, bold)) {
        need(line);
        text(str, L, y, size, color, bold);
        y += line;
      }
    }
    nextPage();
    paragraph(safe(p.name, "项目名称待补充"), 23, 31, ink, true);
    y += 3;
    paragraph(safe(p.client, "客户待确认") + "   /   项目负责人 " + safe(p.owner, "待分派"), 11, 17, muted);
    if (p.solution) {
      paragraph(Briefing.solutionTitle(p), 11, 18, ink, true);
      const components = Briefing.products(p);
      if (components) paragraph("产品与服务　" + components, 10.5, 16, muted);
    }
    y += 11;
    const summary = wrap(safe(Delivery.conclusion(p)), WIDTH - 32, 15, true);
    const counts = "共 " + p.rows.length + " 项，已通过 " + d.passed + " 项。" + Bridge.remaining(d);
    const tally = wrap(counts, WIDTH - 32, 10.5);
    const blockHeight = 24 + 22 * summary.length + 16 * tally.length;
    if (blockHeight > BOTTOM - START) throw tooLong();
    need(blockHeight + 4);
    rect(L, y, WIDTH, blockHeight, d.open.length ? "#faf4e9" : "#e9f6f3");
    rect(L, y, 3, blockHeight, d.open.length ? amber : green);
    y += 10;
    for (const line of summary) {
      text(line, L + 15, y, 15, d.open.length ? amber : green, true);
      y += 22;
    }
    y += 3;
    for (const line of tally) {
      text(line, L + 15, y, 10.5);
      y += 16;
    }
    y += 24;
    const note = scope + "。结论仅适用于下列需求和测试环境，按当前版本最后一轮记录判定。条件变更后需重新验证。" +
      (p.rows.some(r => r.type === "性能") ? "P95 表示至少 95% 的请求能在该时间内完成。" : "") +
      (p.rows.some(r => r.type === "检索") ? "检索结果仅反映文档的返回情况，回答内容和引用链接需另行验证。" : "");
    paragraph(note, 10, 16, muted);
    if (p.aiSummary && typeof p.aiSummary === "string" && p.aiSummary.trim()) {
      y += 12;
      need(45);
      text("AI 辅助摘要 · 已由报告编写人选用", L, y, 11, green, true);
      y += 20;
      paragraph(safe(p.aiSummary), 10.5, 17, ink);
    }
    y += 14;
    for (const r of p.rows) {
      const status = Bridge.status(r), verdict = safe(Delivery.verdict(r));
      const t = status === "待澄清" ? null : r.runs.findLast(item => item.ver === r.ver);
      const key = safe(r.key) + " · v" + num(r.ver);
      const round = t ? " · 第 " + (r.runs.indexOf(t) + 1) + " 轮" : "";
      const meta = key + round + "    /    " + safe(r.type) + "    /    " + safe(r.priority);
      const rows = [];
      function add(value, size, height, color = ink, bold = false, label = "", pad = 0) {
        const x = label ? L + 65 : L;
        const lines = wrap(value, R - x, size, bold);
        lines.forEach((s, i) => rows.push({s, size, height, color, bold, x,
          label: i ? "" : label, pad: i ? 0 : pad}));
      }
      for (const line of wrap(meta, WIDTH - 100, 10))
        rows.push({s: line, x: L, color: muted, height: 18, size: 10, pad: 0});
      rows[0].verdict = verdict;
      add(safe(r.title), 13, 20, ink, true);
      const item = Bridge.planItem(p, r);
      if (item) add(safe(item.approach), 10.5, 16, ink, false, "实施方式", 3);
      if (p.solution) add(Briefing.method(r), 10.5, 16, ink, false, "验证方法", 2);
      add(safe(r.standard, "验收条件待确认"), 10.5, 16, ink, false, "验收条件", 3);
      const extra = Bridge.extraThreshold(r);
      if (extra) add(safe(extra), 10.5, 16, ink, false, "数值门槛", 2);
      add(observation(t, status), 10.5, 16, ink, false, "验证结果", 2);
      if (t) add([safe(t.env, "未注明"), localDate(t.at)].filter(Boolean).join("    /    "),
        10.5, 16, muted, false, "测试环境", 2);
      if (status !== "通过") add(safe(r.owner, "待分派") + " · " + safe(r.due, "待排期") +
        "    " + safe(r.plan, actions[status] || "待安排"), 10.5, 16, ink, false, "后续安排", 2);

      // 短条目整组移入下一页。超过一页的单项按行分页并重复编号。
      const total = rows.reduce((n, row) => n + row.height + row.pad, 10);
      need(total > BOTTOM - START ? 115 : total);
      rect(L, y, WIDTH, .75, edge);
      y += 10;
      for (const row of rows) {
        if (y + row.height + row.pad > BOTTOM) {
          nextPage();
          text(wrap(key + " · 续", WIDTH, 10, true)[0], L, y, 10, green, true);
          y += 21;
        }
        y += row.pad;
        if (row.verdict) text(row.verdict, R, y, 11, status === "通过" ? green : amber, true, true);
        if (row.label) text(row.label, L, y, 10, muted);
        text(row.s, row.x, y, row.size, row.color, row.bold);
        y += row.height;
      }
      y += 11;
    }
    const footerScope = wrap(scope, WIDTH - 175, 9.5)[0];
    pages.forEach((items, i) => {
      page = items;
      rect(L, H - 53, WIDTH, .75, edge);
      text(date + "    /    " + footerScope, L, H - 42, 9.5, muted);
      text("第 " + (i + 1) + " 页，共 " + pages.length + " 页", R, H - 42, 9.5, muted, false, true);
    });
    return pages;
  }

  async function draw(canvas, ctx, commands) {
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "top";
    for (const c of commands) {
      ctx.fillStyle = c.color;
      if ("value" in c) {
        ctx.font = font(c.size, c.bold);
        ctx.textAlign = c.right ? "right" : "left";
        ctx.fillText(c.value, c.x, c.top);
      } else ctx.fillRect(c.x, c.top, c.w, c.h);
    }
    const image = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.94));
    if (!image || image.type !== "image/jpeg" || !image.size)
      throw Error("浏览器未能编码 PDF 页面，请尝试减少所选需求或使用新版浏览器。");
    return image;
  }

  // PDF 内容流均为固定的 ASCII 指令。项目文字只参与画布渲染，不拼接到 PDF 语法中。
  async function file(p) {
    if (!p?.rows?.length) throw Error("请至少选择一项需要验证的需求。");
    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    try {
      const ctx = canvas.getContext("2d", {alpha: false});
      if (!ctx || !canvas.toBlob) throw Error("此浏览器暂不支持 PDF 导出，请使用新版浏览器。");
      ctx.scale(SCALE, SCALE);
      const pages = layout(p, ctx);
      const parts = [], offsets = [0];
      let size = 0;
      function append(data) {
        parts.push(data);
        size += typeof data === "string" ? data.length : data.size;
      }
      function object(content, stream) {
        offsets.push(size);
        append(offsets.length - 1 + " 0 obj\n" + content);
        if (stream) {
          append("\nstream\n");
          append(stream);
          append("\nendstream");
        }
        append("\nendobj\n");
      }
      append("%PDF-1.4\n");
      // 二进制流标记，提醒传输工具保留原始字节。
      append(new Blob([Uint8Array.of(37, 226, 227, 207, 211, 10)]));
      object("<< /Type /Catalog /Pages 2 0 R >>");
      const refs = pages.map((_, i) => 3 + 3 * i + " 0 R").join(" ");
      object("<< /Type /Pages /Count " + pages.length + " /Kids [" + refs + "] >>");
      const drawImage = "q " + W + " 0 0 " + H + " 0 0 cm /Im0 Do Q";
      for (let i = 0; i < pages.length; i++) {
        const id = 3 + 3 * i;
        const image = await draw(canvas, ctx, pages[i]);
        object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] " +
          "/Resources << /XObject << /Im0 " + (id + 1) + " 0 R >> >> /Contents " + (id + 2) + " 0 R >>");
        object("<< /Type /XObject /Subtype /Image /Width " + canvas.width + " /Height " + canvas.height +
          " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + image.size + " >>", image);
        object("<< /Length " + drawImage.length + " >>", drawImage);
        if (size > 60 * 1024 * 1024) throw tooLong();
      }
      const start = size;
      append("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
      for (let i = 1; i < offsets.length; i++) append(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
      append("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF\n");
      return new Blob(parts, {type: "application/pdf"});
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  return Object.freeze({file});
})();
