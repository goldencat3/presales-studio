const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path").posix;
const source = (file) => fs.readFileSync(require.resolve("../" + file), "utf8");
const { Bridge, Briefing } = vm.runInNewContext(
  source("business.js") + "\n" + source("briefing.js") + "\n;({Bridge, Briefing})",
  {
    OfficeIO: require("../fileio.js"),
    Metrics: require("../metrics.js"),
    Handoff: require("../handoff.js"),
    POC: require("../engine.js"),
    now: () => "2026-12-16",
    day: () => "2026-12-17",
    uid: () => "trial",
    who: () => "演练",
    cut: (s) => s,
  },
);
const preview = (p) => Briefing.slides(p).flatMap((s) => [s.title, s.subtitle, s.label, ...s.lines]).join("\n");

// 读取 OfficeIO 生成的 STORE ZIP 本地条目，独立核对关系和 XML 的内容。
async function parts(p) {
  const blob = Briefing.pptx(p);
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  const b = Buffer.from(await blob.arrayBuffer()), entries = new Map();
  let i = 0;
  while (b.readUInt32LE(i) === 0x04034b50) {
    assert.equal(b.readUInt16LE(i + 8), 0);
    const size = b.readUInt32LE(i + 18), len = b.readUInt16LE(i + 26);
    const key = b.toString("utf8", i + 30, i + 30 + len);
    i += 30 + len + b.readUInt16LE(i + 28);
    entries.set(key, b.toString("utf8", i, i + size));
    i += size;
  }
  assert.equal(b.readUInt32LE(i), 0x02014b50);
  assert.equal(entries.size, b.readUInt16LE(b.length - 12));
  return entries;
}
test("汇报直接引用业务判定，显示实际性能、权限场景和复测责任", () => {
  const p = Bridge.seed()[0], before = JSON.stringify(p);
  const s = preview(p);
  assert.match(s, /暂缓交付/);
  assert.match(s, /已通过\s+4 \/ 8/);
  assert.match(s, /必须项待处理\s+2 \/ 5/);
  assert.match(s, /P95 4460 ms.+错误率 2%.+200 条/);
  assert.match(s, /访问权限验证/);
  assert.match(s, /核查慢请求.+杨帆.+2026-12-17/);
  assert.ok(Briefing.slides(p).every((s) => s.label.includes("合成演练")));
  assert.equal(JSON.stringify(p), before);
});
test("当前版本最后一次执行覆盖旧结果，待澄清不沿用实测值", () => {
  const p = Bridge.seed()[0], r = p.rows[0];
  Bridge.record(r, {status:"通过", result:{n:500, p95:2190, errorPct:0.2}});
  assert.match(preview(p), /P95 2190 ms/);
  assert.doesNotMatch(preview(p), /4460/);
  r.confirmed = "";
  assert.doesNotMatch(preview(p), /2190/);
  assert.match(preview(p), /暂不采信/);
  r.ver++;
  r.confirmed = "甲方";
  assert.doesNotMatch(preview(p), /2190|4460/);
  assert.match(preview(p), /当前版本尚无可用/);
});
test("即使检索命中率高，也必须展示越权题数与负例覆盖", () => {
  const p = Bridge.seed()[0], r = p.rows[1];
  p.rows = [r];
  r.type = "检索";
  r.rankGate = {k:3, minSamples:20, minHitPct:90};
  r.standard = "Hit@3 ≥ 90%";
  Bridge.record(r, {status:"未通过", ranking:{n:25, negatives:15, leaks:1, hitPct:96}});
  const text = preview(p);
  assert.match(text, /前 3 条命中率 ≥ 90%/);
  assert.match(text, /命中率 96%.+权限题 15 \/ 25 题.+越权 1 题/);
  assert.match(text, /暂缓交付/);
});
test("空项目、已复核和全部通过均不伪造客户签收", async () => {
  const p = {rows:[]};
  assert.match(preview(p), /还没有验收范围/);
  assert.match(preview(p), /草稿/);
  assert.doesNotMatch(preview(p), /NaN|null|undefined|达到验收条件/);
  assert.ok((await parts(p)).has("ppt/slides/slide1.xml"));
  p.rows = [Bridge.seed()[0].rows[1]];
  p.sign = {name:"内部人员", note:"内部批注"};
  assert.match(preview(p), /达到验收条件/);
  assert.ok(Briefing.slides(p).every((s) => s.label.includes("内部已复核") && s.label.includes("待客户签收")));
  assert.doesNotMatch(preview(p), /已签收|内部批注/);
});
test("动态分页，生成含可编辑文本、宽屏尺寸、页码和完整关系的 PPTX", async () => {
  const p = Bridge.seed()[0];
  p.rows.push(...Array.from({length:20}, (_,i) => ({...p.rows[1], key:"Z" + i})));
  const n = Briefing.slides(p).length, files = await parts(p);
  assert.ok(n > 10);
  assert.match(files.get("ppt/presentation.xml"), /cx="12192000" cy="6858000"/);
  assert.equal([...files.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length, n);
  for (const [k, v] of files) {
    if (k.endsWith(".rels")) {
      for (const [,target] of v.matchAll(/ Target="([^"]+)"/g))
        assert.ok(files.has(path.join(path.dirname(path.dirname(k)), target)), k + " -> " + target);
      assert.doesNotMatch(v, /External/);
    }
  }
  for (let i = 1; i <= n; i++) {
    const file = files.get("ppt/slides/slide" + i + ".xml");
    assert.match(file, /<p:sp>/);
    assert.match(file, /<a:t>合成演练/);
    assert.ok(file.includes(String(i).padStart(2, "0") + "  /  " + n));
    const ids = [...file.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, new Set(ids).size);
  }
  assert.match([...files.values()].join(""), /Z19/);
});
test("隐藏内部字段与常见凭证，转义 XML，长文本裁切不损坏 Unicode", async () => {
  const p = Bridge.seed()[0];
  p.name = '客户<&"测试">\u0001\uDFFF💡' + "超长文本".repeat(1000);
  p.log = ["内部日志"];
  p.tools = ["工具记录"];
  p.rows[0].runs[0].evidence = "内部证据路径";
  p.rows[0].runs[0].observed = "内部原始观察";
  p.rows[0].raw = "内部访谈原话";
  p.rows[0].title = "API_KEY=abc123";
  p.rows[0].plan = "Bearer mytoken";
  p.rows[1].title = "https://intranet/test?q=secret";
  const xml = [...(await parts(p)).values()].join("");
  assert.match(xml, /客户&lt;&amp;&quot;测试&quot;&gt;💡.*…/);
  assert.match(xml, /内容已隐藏/);
  assert.doesNotMatch(xml + preview(p), /工具记录|内部日志|内部访谈原话|内部原始观察|内部证据路径|abc123|intranet|mytoken|�|\u0001/);
  assert.equal(Briefing.safe(0), "0");
  assert.equal(Briefing.safe("", ""), "");
  assert.equal(Briefing.safe("sk-verylongsecret"), "内容已隐藏");
});

test("功能页展示实测观察，整改计划仅在后续安排出现，隐藏含凭据的观察", () => {
  const p = Bridge.seed()[0], r = p.rows[2];
  r.plan = "修复边界记录丢失问题";
  const text = preview(p);
  assert.match(text, /38 条中缺少一条/);
  assert.equal(text.split(r.plan).length, 2);
  assert.equal(text.split("暂缓交付").length, 2);
  r.runs.at(-1).observed = "token=doNotExpose";
  assert.doesNotMatch(preview(p), /doNotExpose/);
});
test("只省略已写入条件的完整数字门槛，存在差异时保留计算依据", () => {
  const p = Bridge.seed()[0], r = p.rows[0];
  assert.equal(Bridge.extraThreshold(r), "");
  r.standard = "高峰期 P95 ≤ 3000 ms";
  assert.match(Bridge.extraThreshold(r), /错误率 ≤ 1%/);
  assert.equal(Bridge.remaining(Bridge.decision({rows:[p.rows[2]]})), "还有 1 项必须条件未满足。");
  assert.equal(Bridge.remaining(Bridge.decision({rows:[p.rows[1]]})), "");
});
