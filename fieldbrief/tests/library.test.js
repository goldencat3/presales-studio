const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Library = require("../library_ui.js");
const Catalog = require("../catalog.js");

const company = "演练科技";
const cards = [
  {
    title: "手册检索云", url: "https://example.org/a", text: "允许按故障编号检索厂家手册，限当年发行的版本。",
    claim: "未经核查的调研报告断言", quote: "按故障编号检索厂家手册",
  },
  { title: "售后培训课", url: "https://example.org/b", text: "提供现场培训及课后练习辅导。" },
];
const chosen = new Set(["use0", "use1"]);
const sources = Library.sourcesFor(cards, chosen);
const product = {
  name: cards[0].title, source: "S1", type: "产品", capabilities: ["混合检索"],
  quote: cards[0].quote, feature: "按编号检索手册",
};
const service = {
  name: cards[1].title, source: "S2", type: "服务",
  quote: cards[1].text, capabilities: ["用户培训"], line: "通用",
};
const reply = (...items) => JSON.stringify({items});

test("新目录扩展模板与示例均能复读，原有八列工作簿保持兼容", () => {
  const csv = fs.readFileSync(path.join(__dirname, "../examples/产品与服务目录.csv"), "utf8");
  const examples = Catalog.demo();
  assert.deepEqual(Catalog.parse(csv), examples);
  const rows = Catalog.rows(examples, true);
  assert.equal(rows[0].length, 12);
  assert.deepEqual(Catalog.parse(rows.map(row => row.join("\t")).join("\n")), examples);
  const old = Catalog.parse(rows.map(row => row.slice(0, 8).join("\t")).join("\n"));
  assert.equal(Catalog.rows(old)[0].length, 8);
  const first = old[0];
  assert.ok(Catalog.same(first, {feature: "", ...first, source: "", boundary: ""}));
  assert.ok(!Catalog.same(first, {...first, boundary: "需授权"}));
  for (const key of ["source", "quote", "feature", "boundary"]) {
    assert.throws(() => Catalog.validate([{...examples[4], [key]: []}]), /文本/);
    assert.throws(() => Catalog.validate([{...examples[4], [key]: "字".repeat(4001)}]), /4000/);
  }
});

test("仅发公司名与逐一勾选的品牌原文，截取长网页并限制总量", () => {
  assert.ok(Library.topicFor(company).includes(company));
  assert.ok(Library.topicFor("甲".repeat(80)).length <= 200);
  for (const name of ["", "甲｜乙", "甲\n乙", "甲".repeat(81)])
    assert.throws(() => Library.topicFor(name), /公司/);
  const selected = Library.sourcesFor(cards, new Set(["use0"]));
  const text = Library.prompt(company, selected);
  assert.ok(text.includes(cards[0].text) && text.includes("【S1】") && text.includes(company));
  for (const omitted of [cards[1].title, cards[1].text, cards[0].claim, cards[0].url])
    assert.ok(!text.includes(omitted));
  assert.deepEqual(Library.sourcesFor([cards[0], cards[0]], chosen), selected);
  const many = Array.from({length: 13}, (_, i) => ({
    ...cards[0], url: "https://example.org/" + i, text: "前".repeat(7000) + cards[0].text,
  }));
  const all = new Set(many.map((_, i) => "use" + i));
  const partial = Library.sourcesFor(many.slice(0, 12), all);
  assert.ok(partial.every(s => s.text.length === 3500 && s.text.includes(product.quote)));
  assert.ok(Library.prompt(company, partial).length < 50000);
  assert.throws(() => Library.sourcesFor(many, all), /12/);
  assert.throws(() => Library.sourcesFor(cards, new Set()), /勾选/);
  for (const url of ["", "javascript:alert(1)", "http://user:pass@example.org/"])
    assert.throws(() => Library.sourcesFor([{...cards[0], url}], chosen), /网址|地址/);
});

test("引文须逐字匹配所指来源正文，名称出自同一来源且不能取自已删减内容", () => {
  const bad = [
    null, {}, {...product, quote: "手册"}, {...product, type: "未知"},
    {...product, source: "S3"}, {...product, name: service.name},
    {...product, quote: cards[1].text}, {...product, source: cards[0].url},
    {...product, quote: "允许按故障编号检索所有厂家手册"},
  ];
  const result = Library.parse(reply(...bad, product), sources, company, []);
  assert.equal(result.rejected, bad.length);
  assert.equal(result.items.length, 1);
  const modified = Library.prompt(company, sources).replace(product.quote, "已隐去");
  assert.equal(Library.parse(reply(product), sources, company, [], modified).items.length, 0);
  for (const text of ["", "段落", "[]", reply(...Array(13).fill(product))])
    assert.throws(() => Library.parse(text, sources, company, []), /格式/);
});

test("模型无权设置引用地址、编号与依赖，同名候选跳过，适用性缺少依据则待核实", () => {
  const existing = [{...Catalog.demo()[4], id: "WEB-001"}];
  const old = structuredClone(existing);
  const candidate = {...product, id: existing[0].id, requires: ["WEB-001"],
    excludes: ["BAD"], approved: true, url: "https://untrusted.invalid/"};
  const response = "```json\n" + reply(candidate, product, service) + "\n```";
  const {items, duplicates} = Library.parse(response, sources, company, existing);
  assert.deepEqual(existing, old);
  assert.equal(duplicates, 1);
  assert.deepEqual(items[0], {
    id: "WEB-002", name: product.name, type: "产品", line: company, description: "待核实",
    feature: product.feature, boundary: "待核实", source: cards[0].url, quote: cards[0].quote,
    capabilities: product.capabilities, requires: [], excludes: [],
  });
  assert.equal(items[1].type, "服务");
  assert.equal(items[1].source, cards[1].url);
  const saved = Catalog.validate([...existing, ...items]);
  assert.equal(Library.parse(response, sources, company, saved).items.length, 0);
});
