// 不联网的资料核查模块。所有引文均来自正文切片，候选指标须经人工复核。
const Sources = (() => {
  const str = (x) => (typeof x === "string" ? x : "");
  const fold = (x) =>
    str(x).normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const key = (x) => fold(x).replaceAll(" ", "");
  const take = (n) =>
    Number.isFinite(Number(n)) ? Math.min(200, Math.max(0, Math.trunc(n))) : 12;
  const DAY = 86400000;
  const memory = new WeakMap();

  function urlOf(s) {
    try {
      const u = new URL(str(s));
      return ["https:", "http:"].includes(u.protocol) &&
        !u.username &&
        !u.password
        ? u.href
        : "";
    } catch {
      return "";
    }
  }

  // 文本内容的短指纹用于生成界面 ID，去重和差异判断仍用原文。
  function fingerprint(s) {
    let n = 2166136261;
    for (let i = 0; i < s.length; i++)
      n = Math.imul(n ^ s.charCodeAt(i), 16777619);
    return (n >>> 0).toString(36);
  }
  function dateOf(x) {
    if (x instanceof Date && Number.isFinite(+x))
      return x.toISOString().slice(0, 10);
    const date = str(x)
      .trim()
      .replace(/[/年.]/g, "-")
      .replace("月", "-")
      .replace("日", "");
    const m = date.match(/^(\d{4})-(\d\d?)-(\d\d?)(?:$|T| )/);
    if (!m) return "";
    const iso = [m[1], m[2].padStart(2, "0"), m[3].padStart(2, "0")].join("-");
    const t = Date.parse(iso + "T00:00:00Z");
    return Number.isFinite(t) && dateOf(new Date(t)) === iso ? iso : "";
  }
  function freshness(doc, days = 90, today = new Date()) {
    const date = dateOf(doc?.date),
      t = dateOf(today);
    if (!date || !t) return { label: "日期待核", days: null, stale: true };
    const age = (Date.parse(t) - Date.parse(date)) / DAY;
    const max = Number.isFinite(+days) && +days >= 0 ? +days : 90;
    const label =
      age < 0
        ? "日期晚于核查日"
        : age === 0
          ? "当日发布"
          : age + " 天前" + (age > max ? " · 待复核" : "");
    return { label, days: age, stale: age < 0 || age > max };
  }

  function readHeader(text) {
    const header = {};
    for (const raw of text.slice(0, 1600).split(/\r?\n/).slice(0, 10)) {
      const line = raw.trim();
      if (!line || line === "---") continue;
      const h = line.match(/^#{1,6}\s+(.+)$/);
      if (h) {
        header.title ||= h[1];
        continue;
      }
      if (urlOf(line)) {
        header.url ||= line;
        continue;
      }
      const m = line.match(
        /^(title|标题|来源标题|source|url|链接|网址|来源|date|日期|发布日期|发布于)\s*[:：]\s*(.+)$/i,
      );
      if (!m) break;
      const v = m[2].replace(/^['"]|['"]$/g, "");
      if (/date|日期|发布/i.test(m[1])) header.date ||= v;
      else if (/title|标题/i.test(m[1])) header.title ||= v;
      else header.url ||= urlOf(v);
    }
    return header;
  }
  function splitTexts(text) {
    // 保护 Markdown 文件开头的元信息块。
    const front =
      text.match(
        /^---[ \t]*\r?\n[\s\S]{0,1600}?\r?\n---[ \t]*(?:\r?\n|$)/,
      )?.[0] || "";
    const parts = text
      .slice(front.length)
      .split(/^[ \t]*---[ \t]*(?:\r?\n|$)/m);
    parts[0] = front + parts[0];
    return parts;
  }
  function importedEntries(input) {
    if (typeof input === "string") {
      const raw = input.replace(/^\uFEFF/, "");
      if (raw.length > 6000000) throw new Error("导入文件过大，请按来源拆分");
      if (/^\s*%PDF-/.test(raw) || raw.includes("\u0000"))
        throw new Error("请先从 PDF 或二进制文件提取文字");
      const looksLikeJSON = /^\s*(?:\{|\[\s*[{"\]])/.test(raw);
      if (!looksLikeJSON) return splitTexts(raw);
      try {
        input = JSON.parse(raw);
      } catch {
        throw new Error("无法解析调研 JSON，请核对格式");
      }
    }
    if (Array.isArray(input)) return input;
    const pack =
      input?.docs ?? input?.documents ?? input?.sources ?? input?.cards;
    // SDK 返回的候选结论没有原文时不能视作证据。
    return Array.isArray(pack) ? pack : [input];
  }
  function importText(input, meta = {}) {
    const entries = importedEntries(input);
    if (entries.length > 500)
      throw new Error("单次最多处理 500 条来源，请分批导入");
    const docs = [],
      seen = new Set(),
      ids = new Set();
    let size = 0,
      segments = 0;
    for (const entry of entries) {
      const src = entry && typeof entry === "object" ? entry : {};
      const text =
        str(entry) ||
        str(src.text) ||
        str(src.raw_content) ||
        str(src.content) ||
        (Array.isArray(src.pages)
          ? src.pages.map((p) => str(p) || str(p?.text)).join("\f")
          : "");
      if (!text.trim()) continue;
      if (text.includes("\u0000") || /^\s*%PDF-/.test(text))
        throw new Error("请先提取 PDF 文字");
      size += text.length;
      if (size > 2000000)
        throw new Error("单次正文最多 200 万字符，请按来源分批导入");
      const h = readHeader(text);
      const url = urlOf(src.url || src.source || h.url || meta.url);
      const title = (
        str(src.title) ||
        h.title ||
        str(meta.title) ||
        (url ? new URL(url).hostname : "未命名资料")
      )
        .trim()
        .slice(0, 200);
      const date =
        dateOf(src.date || src.published_date || h.date || meta.date) || "未知";
      const vendor = str(src.vendor || meta.vendor).trim();
      const unique = JSON.stringify([vendor, url || title, date, text]);
      if (seen.has(unique)) continue;
      seen.add(unique);
      segments += sentences(text).length;
      if (segments > 60000)
        throw new Error("总分句数超过 6 万句，请按来源分批导入");
      const supplied =
        str(src.id) || (entries.length === 1 ? str(meta.id) : "");
      const base = /^[a-zA-Z0-9_-]{1,100}$/.test(supplied)
        ? supplied
        : "doc-" + fingerprint(unique);
      let id = base;
      for (let n = 2; ids.has(id); n++) id = base + "-" + n;
      ids.add(id);
      docs.push({ id, title, url, date, text, ...(vendor ? { vendor } : {}) });
    }
    if (!docs.length) throw new Error("没有可核对的正文，请补充资料原文");
    return docs;
  }

  // 按原文的 UTF-16 索引切分。小数点、域名、版本号内部的句点不作为句尾。
  function sentences(text) {
    const parts = [];
    let page = 1,
      line = 1,
      start = 0;
    function push(end) {
      while (start < end && /\s/u.test(text[start])) start++;
      while (end > start && /\s/u.test(text[end - 1])) end--;
      if (end > start) {
        if (parts.length >= 30000)
          throw new Error("单篇分句超过 3 万句，请按章节拆分");
        parts.push({ start, end, page, line, quote: text.slice(start, end) });
      }
    }
    const breaks = /[\r\n\f]|[。！？；]+[”’」』]?|[.!?;]{1,5}["’”]?(?=\s|$)/gu;
    for (const m of text.matchAll(breaks)) {
      const end = m.index + m[0].length;
      if (
        m[0] === "." &&
        /\b(?:e\.g|i\.e|Dr|Mr|Ms|vs|Inc|Fig|No)$/i.test(
          text.slice(Math.max(start, m.index - 5), m.index),
        )
      )
        continue;
      push(end);
      if (m[0] === "\f") page++;
      if (
        m[0] === "\n" ||
        m[0] === "\f" ||
        (m[0] === "\r" && text[end] !== "\n")
      )
        line++;
      start = end;
    }
    push(text.length);
    return parts;
  }

  function terms(text) {
    const out = [];
    for (const token of fold(text).match(
      /[\p{Script=Han}]+|[a-z]+|[0-9]+(?:\.[0-9]+)*/gu,
    ) || []) {
      if (!/\p{Script=Han}/u.test(token)) {
        out.push(token);
        continue;
      }
      const chars = Array.from(token);
      if (chars.length === 1) out.push(token);
      for (let i = 1; i < chars.length; i++) out.push(chars[i - 1] + chars[i]);
    }
    return out;
  }
  function termCounts(s) {
    const counts = new Map();
    const tokens = terms(s);
    for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
    return { counts, length: tokens.length };
  }
  function index(doc) {
    const cached = memory.get(doc);
    if (cached && cached.text === doc.text) return cached.rows;
    const rows = sentences(str(doc.text)).map((part) => ({
      ...part,
      ...termCounts(part.quote),
    }));
    memory.set(doc, { text: doc.text, rows });
    return rows;
  }

  // 带单位的数值优先于版本号和裸数字。保留量纲、货币、上下限及区间。
  const amount =
    /(?:(?:不超过|不低于|至少|至多|最大|最多|最高|最低|约|[<>≤≥]=?)\s{0,6})?(?:[¥￥$€]\s{0,6})?\d[\d,]{0,17}(?:\.\d{1,9})?(?:\s{0,6}[-~至–～]\s{0,6}\d{1,18}(?:\.\d{1,9})?)?\s{0,6}(?:亿元|万元|元|人民币|美元|美金|毫秒|秒钟?|分钟|小时|天|日|周|个月|年|用户|人次|人|台|节点|次|个|套|路|并发|万|亿|[%％]|(?:tokens?|users?|days?|hours?|minutes?|seconds?|months?|years?|requests?|ms|min|s|KiB|MiB|GiB|TiB|[kmgt]?bps|[kmgt]?b|qps|rps|USD|CNY)\b)(?:\s*\/\s*(?:月|日|年|天|次|小时|分钟|秒|用户|人|[A-Za-z]+))?/gi;
  function attribute(quote) {
    const matches = [];
    for (const m of quote.matchAll(amount)) {
      matches.push(m);
      if (matches.length >= 10) break;
    }
    const match =
      matches.find((m) => !/(?:年|日)$/.test(m[0])) ||
      matches[0] ||
      quote.match(
        /(?:(?:\bv(?:ersion)?|版本)\s*)?\d{1,8}(?:\.\d{1,8}){2,5}|(?:\bv(?:ersion)?\s*|版本\s*)\d+(?:\.\d+){0,5}|[¥￥$€]\s*\d+(?:\.\d+)?/i,
      ) ||
      quote.match(/(?:[:：=]|为)\s*\d+(?:\.\d+)?/);
    const value = match?.[0].trim().replace(/^[:：=为]\s*/, "") || "";
    const label = match
      ? quote
          .slice(Math.max(0, match.index - 100), match.index)
          .split(/[，,|。；]/)
          .at(-1)
          .trim()
          .replace(/^[*#\s-]+|[为是:=：\s]+$/g, "")
          .slice(-60)
      : "";
    return { field: label, value };
  }
  const cue =
    /(?:定价|限额|保留|留存|费用|支持|上限|要求|发布|上线|可用性|仅限|至少|允许|限于|不得|必须|配置|延期|价格|启用|停售|提供|限制|包含|\b(?:support\w*|require\w*|limits?|prices?|retention|allows?|available|sla|beta)\b)/iu;
  function weight(part) {
    const q = part.quote;
    if (
      !part.length ||
      /^(?:#{1,6}\s|https?:\/\/|(?:title|标题|url|来源|日期|发布日期|date|链接|网址)\s*[:：])/i.test(
        q,
      )
    )
      return -1;
    let score = 1;
    if (cue.test(q)) score += 3;
    if (attribute(q).value) score += 4;
    if (part.length >= 5 && part.length <= 100) score++;
    if (q.length > 420) score -= 1;
    return score;
  }
  function result({ doc, row, score }) {
    const { start, end, page, line, quote } = row;
    const before = doc.text.slice(Math.max(0, start - 45), start);
    const after = doc.text.slice(end, end + 45);
    return {
      docId: doc.id,
      ...(doc.vendor ? { vendor: doc.vendor } : {}),
      title: doc.title || "",
      url: urlOf(doc.url),
      date: doc.date || "未知",
      start,
      end,
      line,
      page,
      quote,
      snippet: before + quote + after,
      ...attribute(quote),
      score: Math.round(score * 1000) / 1000,
    };
  }
  function ranked(entries, n) {
    const selected = [],
      seen = new Map();
    for (const e of entries.sort((a, b) => b.score - a.score)) {
      if (selected.length >= n) break;
      if (!seen.has(e.doc)) seen.set(e.doc, new Set());
      const key = e.row.quote.replace(/\s+/g, " ");
      if (seen.get(e.doc).has(key)) continue;
      seen.get(e.doc).add(key);
      selected.push(result(e));
    }
    return selected;
  }
  function extract(doc, limit = 12) {
    return ranked(
      index(doc)
        .map((row) => ({ doc, row, score: weight(row) }))
        .filter((e) => e.score > 0),
      take(limit),
    );
  }
  function search(docs, query, limit = 12) {
    const n = take(limit);
    if (!n || !docs.length) return [];
    const q = fold(query).slice(0, 256);
    if (!q) {
      const samples = docs.map((d) => extract(d, n)),
        chosen = [];
      for (let i = 0; i < n; i++)
        for (const rows of samples) {
          if (rows[i]) chosen.push(rows[i]);
          if (chosen.length === n) return chosen;
        }
      return chosen;
    }
    const tokens = [...new Set(terms(q))];
    const df = new Map(tokens.map((t) => [t, 0]));
    let count = 0,
      total = 0;
    // BM25 以句子为文档。只统计本次查询词的句频。
    for (const doc of docs)
      for (const row of index(doc)) {
        total += row.length;
        count++;
        for (const t of tokens) if (row.counts.has(t)) df.set(t, df.get(t) + 1);
      }
    const average = total / count || 1;
    const idf = new Map(
      tokens.map((t) => [
        t,
        Math.log(1 + (count - df.get(t) + 0.5) / (df.get(t) + 0.5)),
      ]),
    );
    const hits = [];
    for (const doc of docs) {
      const titleMatch = fold(doc.title).includes(q);
      for (const row of index(doc)) {
        let score = 0;
        for (const t of tokens) {
          const tf = row.counts.get(t);
          if (tf)
            score +=
              (idf.get(t) * tf * 2.2) /
              (tf + 1.2 * (0.25 + (0.75 * row.length) / average));
        }
        if (fold(row.quote).includes(q)) score += 2;
        if (titleMatch) score += Math.max(0, weight(row)) / 15;
        if (score > 0) hits.push({ doc, row, score });
      }
    }
    return ranked(hits, n);
  }

  // 多重集合保留重复次数。只忽略空白和句子顺序，大小写和计量单位的改变也会列出。
  function diff(oldDoc, newDoc) {
    const rows = (doc) =>
      sentences(typeof doc === "string" ? doc : str(doc?.text)).map(
        (s) => s.quote,
      );
    const old = rows(oldDoc),
      recent = rows(newDoc);
    const fingerprint = (s) => s.replace(/\s+/g, " ").trim();
    function subtract(a, b) {
      const counts = new Map();
      for (const s of b) {
        const f = fingerprint(s);
        counts.set(f, (counts.get(f) || 0) + 1);
      }
      return a.filter((s) => {
        const f = fingerprint(s);
        if (!counts.get(f)) return true;
        counts.set(f, counts.get(f) - 1);
        return false;
      });
    }
    const added = subtract(recent, old),
      removed = subtract(old, recent);
    return {
      added,
      removed,
      unchanged: old.length - removed.length,
      changed: !!(added.length + removed.length),
    };
  }

  // 只换算无附加条件的简单时间量。版本号、区间、价格周期和其他量纲保守比较。
  function magnitude(s) {
    const raw = key(s);
    const duration = raw.match(
      /^(\d+(?:\.\d+)?)(毫秒|ms|秒|s|seconds?|分钟|min|minutes?|小时|h|hours?|天|days?)$/,
    );
    if (!duration) return str(s).normalize("NFKC").replace(/\s/g, "");
    const u = duration[2];
    const scale = /^(毫秒|ms)$/.test(u)
      ? 1
      : /^(秒|s|seconds?)$/.test(u)
        ? 1000
        : /^(分钟|min|minutes?)$/.test(u)
          ? 60000
          : /^(小时|h|hours?)$/.test(u)
            ? 3600000
            : 86400000;
    return Math.round(+duration[1] * scale * 1e6) / 1e6 + "ms";
  }
  function conflicts(cards) {
    const groups = new Map(),
      pairs = [];
    for (const [j, c] of cards.entries()) {
      if (!c || c.excluded || ["分析推断", "待验证"].includes(c.kind)) continue;
      const value = String(c.value ?? "").trim(),
        field = str(c.field).trim(),
        k = JSON.stringify([key(c.vendor), key(field)]);
      if (!field || !value) continue;
      if (!groups.has(k)) groups.set(k, []);
      const group = groups.get(k),
        v = magnitude(value);
      for (const a of group)
        if (a.v !== v) {
          pairs.push({ i: a.i, j, field, left: a.value, right: value });
        }
      group.push({ i: j, value, v });
    }
    return pairs;
  }

  return { importText, extract, search, freshness, diff, conflicts };
})();
if (typeof module !== "undefined") module.exports = Sources;
