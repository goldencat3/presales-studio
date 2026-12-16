const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = file => fs.readFileSync(require.resolve("../" + file), "utf8");

// 模拟不同字宽，保留传入画布的文字与坐标，另按 byte offset 校验每个 PDF 对象。
function fixture(encode = true) {
  const pages = [];
  let current;
  const ctx = {
    scale(x, y) { assert.equal(x, 3); assert.equal(y, 3); },
    measureText(text) {
      const size = Number(this.font.match(/([\d.]+)px/)[1]);
      return {width: [...text].reduce((sum, c) => sum + size * (c.charCodeAt(0) < 128 ? 0.56 : 1), 0)};
    },
    fillRect(x, y, w, h) {
      if (x === 0 && y === 0) current = [];
      assert.ok(x >= 0 && y >= 0 && x + w <= 595 && y + h <= 842);
    },
    fillText(text, x, y) {
      const width = this.measureText(text).width;
      const left = this.textAlign === "right" ? x - width : x;
      assert.ok(left >= 42 && left + width <= 553 && y >= 20 && y < 810, text);
      current.push(text);
    },
  };
  const canvas = {
    getContext: () => ctx,
    toBlob(done, mime) {
      assert.equal(mime, "image/jpeg");
      assert.equal(this.width, 1785);
      assert.equal(this.height, 2526);
      pages.push(current);
      done(encode ? new Blob([Uint8Array.from([255, 216, 34, 9, 88, 255, 217])], {type: mime}) : null);
    },
  };
  const { Bridge, ReportPDF } = vm.runInNewContext(
    source("business.js") + "\n" + source("briefing.js") + "\n" + source("pdf_export.js") +
    "\n;({Bridge, ReportPDF})",
    {
      Blob, document: { createElement: name => { assert.equal(name, "canvas"); return canvas; } },
      Metrics: require("../metrics.js"), POC: require("../engine.js"),
      day: () => "2026-12-16", now: () => "2026-12-16", uid: () => "demo", who: () => "演练",
      Delivery: {
        verdict: r => r.confirmed ? "单项判定" : "待确认",
        conclusion: p => p.partial ? "本次所选范围的结论" : "本项目的结论",
      },
    },
  );
  const p = Bridge.seed()[0];
  return { p, pages, canvas, file: ReportPDF.file, text: () => pages.flat().join("\n") };
}

test("PDF 对象索引与页面数正确，页面标明演练、范围、判定和当前结果", async () => {
  const { p, file, pages, text, canvas } = fixture();
  p.scopeLabel = "全部 8 项";
  const pdf = await file(p);
  assert.equal(pdf.type, "application/pdf");
  const bytes = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
  assert.ok(bytes.startsWith("%PDF-1.4") && bytes.endsWith("%%EOF\n"));
  const start = Number(bytes.match(/startxref\n(\d+)/)[1]);
  const xref = bytes.slice(start).split("\n");
  assert.equal(xref[0], "xref");
  assert.equal(xref[1], "0 " + (pages.length * 3 + 3));
  for (let n = 1; n <= pages.length * 3 + 2; n++) {
    const pos = Number(xref[2 + n].slice(0,10));
    assert.ok(bytes.startsWith(n + " 0 obj\n", pos));
  }
  assert.ok(bytes.includes("/Count " + pages.length + " /Kids"));
  assert.equal(bytes.match(/\/Filter \/DCTDecode/g).length, pages.length);
  assert.ok(pages.length >= 2);
  assert.ok(pages.every(page => page.includes("合成演练 · 不用于客户签收")));
  assert.ok(pages.every(page => page.some(t => t.includes("全部 8 项"))));
  assert.match(text(), /已通过 4 项/);
  assert.match(text(), /本项目的结论/);
  assert.match(text(), /单项判定/);
  assert.match(text(), /4460 ms/);
  assert.match(text(), /38 条中缺少一条/);
  assert.match(text(), /待确认/);
  assert.equal(canvas.width + canvas.height, 0);
});

test("局部范围、已采用摘要和草稿可见，内部路径、凭据、失效轮次与范围外条目排除", async () => {
  const { p, file, text } = fixture();
  const r = p.rows[0];
  r.ver++;
  r.plan = "password=secret";
  r.owner = "/Users/anyone/snapshot";
  Object.assign(p, {rows:[r], scopeLabel:"仅选定 1 / 8 项", partial:true, demo:false, aiSummary:"按相同负载再次验证。"});
  await file(p);
  assert.match(text(), /仅选定 1 \/ 8 项/);
  assert.match(text(), /本次所选范围的结论/);
  assert.match(text(), /按相同负载再次验证/);
  assert.match(text(), /内容已隐藏/);
  assert.match(text(), /草稿 · 待内部复核与客户签收/);
  assert.doesNotMatch(text(), /本项目的结论|secret|snapshot|R02|4460|round-1.csv/);
});

test("检索结果展示命中、禁用文档和越权信息，待澄清不采信本轮数字", async () => {
  const { p, file, text } = fixture();
  const r = p.rows[1];
  r.type = "检索";
  r.standard = "命中率至少 80%";
  r.rankGate = { k:5, minHitPct:80, minSamples:15 };
  r.runs = [{ver:r.ver, status:"未通过", ranking:{n:25,hits:24,hitPct:96,negatives:5,leaks:1}}];
  p.rows = [r];
  p.demo = false;
  p.sign = {name:"内部复核人", note:"内部笔记"};
  await file(p);
  assert.match(text(), /命中率 96%/);
  assert.match(text().replace(/\n/g, ""), /5 题设置了禁用文档，1 题返回了禁用文档/);
  assert.match(text(), /内部已复核 · 待客户签收/);
  assert.doesNotMatch(text(), /内部笔记/);
  const second = fixture();
  r.confirmed = "";
  await second.file(p);
  assert.match(second.text(), /暂不采用已有结果/);
  assert.doesNotMatch(second.text(), /96%/);
});

test("超长中文与连续英文按行跨页，避免丢失尾部和截断 Unicode 码点", async () => {
  const { p, file, text, pages } = fixture();
  p.rows = [p.rows[1]];
  p.rows[0].standard = "查询数据💡".repeat(700) + "X".repeat(800) + "最后一条验收条件";
  await file(p);
  assert.ok(pages.length > 2);
  assert.match(text(), /最后一条验收条件/);
  assert.equal(text().match(/💡/gu).length, 700);
  assert.equal(text().match(/X/g).length, 800);
  assert.ok(pages.every(page => page.some(t => t.includes("R02"))));
});

test("空选区、编码失败或过大报告会提示，失败后释放画布", async () => {
  const { p, file, canvas } = fixture(false);
  await assert.rejects(file({rows:[]}), /至少选择/);
  await assert.rejects(file(p), /未能编码/);
  assert.equal(canvas.width + canvas.height, 0);
  p.rows[0].standard = "条".repeat(260000);
  await assert.rejects(file(p), /分批/);
});

test("PDF 按方案版本标识范围、实施方式与验证方法，部分验证不带完整清单或其他项", async () => {
  const { p, file, text } = fixture();
  const r = p.rows[1];
  r.qid = "Q2";
  r.method = "使用授权账号复查";
  Object.assign(p, {
    rows:[r], partial:true, scopeLabel:"仅选定 1 / 8 项",
    solution:{version:6,name:"门户迁移方案",components:["全量组件"],summary:"内部背景",
      items:[{qid:"Q1",approach:"外部工单"}, {qid:"Q2",approach:"统一登录",risks:"内部风险"}]},
  });
  await file(p);
  for (const required of ["方案 v6","门户迁移方案","仅选定 1 / 8 项","实施方式","统一登录","验证方法","使用授权账号复查"])
    assert.ok(text().includes(required),required);
  assert.doesNotMatch(text(), /全量组件|内部背景|内部风险|外部工单|R01/);
});
