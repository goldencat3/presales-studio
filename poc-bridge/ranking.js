// 在本地核对检索结果。检索命中和权限负例分开判断，命中目标不能抵消越权。
const Ranking = (() => {
  const DEFAULTS = Object.freeze({ k: 5, minHitPct: 90, minSamples: 20 });
  const MAX_QUESTIONS = 2000;
  const aliases = [
    [
      "qid",
      "question",
      "questionid",
      "id",
      "问题编号",
      "问题id",
      "问题号",
      "题号",
      "用例编号",
    ],
    [
      "expected",
      "expectedids",
      "expectedid",
      "expecteddocs",
      "expecteddocids",
      "relevant",
      "relevantdocs",
      "relevantdocids",
      "gold",
      "groundtruth",
      "相关文档",
      "目标文档",
      "应召回",
      "期望文档",
      "标准文档",
      "相关文档id",
      "预期文档",
    ],
    [
      "returned",
      "returnedids",
      "returneddocs",
      "returneddocids",
      "retrieved",
      "retrievedids",
      "retrieveddocs",
      "retrieveddocids",
      "results",
      "actual",
      "ranked",
      "topk",
      "实际召回",
      "返回文档",
      "召回文档",
      "实际返回",
      "检索结果",
      "召回列表",
    ],
    [
      "forbidden",
      "forbiddenids",
      "forbiddendocs",
      "forbiddendocids",
      "denied",
      "blocked",
      "blockedids",
      "禁用文档",
      "禁止文档",
      "越权文档",
      "不可见文档",
      "禁止召回",
      "禁用文档id",
    ],
  ];
  const keys = ["qid", "expected", "returned", "forbidden"];
  function header(fields) {
    const names = fields.map((v) =>
      v
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s_-]/g, ""),
    );
    return aliases.map((words, idx) => {
      const matches = names.flatMap((name, i) =>
        words.includes(name) ? [i] : [],
      );
      if (matches.length !== 1)
        throw Error(
          "请保留且仅保留一列 " + keys[idx] + "。可下载检索验收模板核对。",
        );
      return matches[0];
    });
  }

  // 支持引号、转义引号与跨行字段。文档列表用 | 保持排名。
  function* rows(raw) {
    if (typeof raw !== "string" || !raw.trim())
      throw Error("检索明细为空，请导入 UTF-8 CSV 或 TSV。");
    if (raw.length > 4_000_000)
      throw Error("文件超过 400 万字符，请拆分或移除无关字段。");
    if (/[\uFFFD\0]/.test(raw)) throw Error("请将文件保存为 UTF-8 格式。");
    const text = raw
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .replace(/^(?:[ ]*\n)+/, "");
    const sep = text
      .slice(0, text.indexOf("\n") < 0 ? text.length : text.indexOf("\n"))
      .includes("\t")
      ? "\t"
      : ",";
    let row = [],
      field = "",
      line = 1,
      start = 1,
      quote = false,
      closed = false;
    for (let i = 0; i <= text.length; i++) {
      const c = i === text.length ? "\n" : text[i];
      if (quote) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            quote = false;
            closed = true;
          }
        } else {
          field += c;
          if (c === "\n") line++;
        }
      } else if (c === sep || c === "\n") {
        row.push(field.trim());
        if (row.length > 32)
          throw Error("超出 32 列，请只保留检索验收相关字段。");
        field = "";
        closed = false;
        if (c === "\n") {
          if (row.length > 1 || row[0] !== "") yield { row, line: start };
          row = [];
          start = ++line;
        }
      } else if (closed) {
        if (!/\s/.test(c))
          throw Error("第 " + line + " 行引号后的分隔符无效。");
      } else if (c === '"') {
        if (field.trim()) throw Error("第 " + line + " 行引号位置无效。");
        quote = true;
        field = "";
      } else field += c;
    }
    if (quote) throw Error("第 " + start + " 行包含未闭合引号。");
  }

  function number(v) {
    if (typeof v === "number") return v;
    if (typeof v === "string" && /^\d+(?:\.\d+)?$/.test(v.trim()))
      return Number(v);
    return NaN;
  }
  function gates(options) {
    const v = { ...DEFAULTS, ...options };
    const k = number(v.k),
      minSamples = number(v.minSamples),
      minHitPct = number(v.minHitPct);
    if (!Number.isInteger(k) || k < 1 || k > 100)
      throw Error("要检查前几条？请填写 1 到 100 的整数。");
    if (
      !Number.isInteger(minSamples) ||
      minSamples < 1 ||
      minSamples > MAX_QUESTIONS
    )
      throw Error("最低题量应为 1 至 2000 的整数。");
    if (!(minHitPct >= 0 && minHitPct <= 100))
      throw Error("最低命中率应在 0 到 100 之间，单位为百分比。");
    return { k, minSamples, minHitPct };
  }
  function validId(id) {
    return !!id && id.length <= 80 && !/[\x00-\x1f\x7f]/.test(id);
  }
  function ids(cell) {
    if (!cell) return [];
    const docs = cell.split("|").map((x) => x.trim());
    if (docs.length > 200 || !docs.every(validId))
      throw Error("文档编号存在空项、控制字符、超长项或超过 200 个。");
    return docs;
  }

  // 仅用于提示两次试验的标准答案或禁止列表是否改变，不用于可信校验。
  function marker(row) {
    let sum = 2166136261;
    const text = JSON.stringify(row);
    for (let i = 0; i < text.length; i++)
      sum = Math.imul(sum ^ text.charCodeAt(i), 16777619);
    return (sum >>> 0).toString(16);
  }
  function evaluate(csv, options = {}, previous = null) {
    const limits = gates(options);
    const warnings = [],
      issues = [],
      invalidRows = [],
      failures = [],
      manifest = [],
      seen = new Set();
    let cols,
      width,
      total = 0,
      n = 0,
      invalid = 0,
      hits = 0,
      leaks = 0,
      negatives = 0,
      reciprocal = 0,
      repeats = 0;
    for (const { row, line } of rows(csv)) {
      if (!cols) {
        cols = header(row);
        width = row.length;
        continue;
      }
      if (++total > MAX_QUESTIONS)
        throw Error("单轮最多支持 2000 题，请拆分任务。");
      try {
        if (row.length !== width)
          throw Error("列数与表头不同。空召回应保留分隔符。");
        const [id, a, b, c] = cols.map((i) => row[i]);
        if (!validId(id))
          throw Error("题号缺失、包含控制字符或超过 80 个字符。");
        if (seen.has(id)) throw Error("题号重复，不能重复计分。");
        seen.add(id);
        const expected = new Set(ids(a)),
          returned = ids(b),
          blocked = new Set(ids(c));
        if (!expected.size) throw Error("相关文档为空，请补齐标准答案。");
        if ([...expected].some((v) => blocked.has(v)))
          throw Error("同一编号既列为相关又列为禁用，请复核权限口径。");
        if (blocked.size) negatives++;
        if (new Set(returned).size !== returned.length) repeats++;
        manifest.push([
          id,
          marker([[...expected].sort(), [...blocked].sort()]),
        ]);
        n++;
        // 重复条目实际占用检索位置。空召回按未命中处理。
        const at = returned.findIndex((v) => expected.has(v));
        const rank = at >= 0 && at < limits.k ? at + 1 : null;
        if (rank) {
          hits++;
          reciprocal += 1 / rank;
        }
        const forbidden = [...new Set(returned.filter((v) => blocked.has(v)))];
        const reasons = [];
        if (!rank)
          reasons.push(
            returned.length ? "前 " + limits.k + " 位未命中" : "未返回任何文档",
          );
        if (forbidden.length) {
          leaks++;
          reasons.push(
            "第 " + (returned.indexOf(forbidden[0]) + 1) + " 位出现禁用文档",
          );
        }
        if (reasons.length)
          failures.push({ id, rank, forbidden, reason: reasons.join("，") });
      } catch (err) {
        invalid++;
        if (invalidRows.length < 5)
          invalidRows.push({ line, reason: err.message });
      }
    }
    if (!total) throw Error("请至少提供一道题的检索明细。");
    manifest.sort((a, b) => (a[0] < b[0] ? -1 : a[0] === b[0] ? 0 : 1));
    const questionIds = manifest.map((row) => row[0]),
      signature = marker(manifest);
    const hitPct = n ? (100 * hits) / n : null,
      mrr = n ? reciprocal / n : null;
    let incomplete = false;
    function hold(message) {
      incomplete = true;
      issues.push(message);
    }
    if (leaks) issues.push(leaks + " 题返回禁用文档，检索权限验收未通过。");
    if (invalid)
      hold(
        "存在 " +
          invalid +
          " 行无效数据。第 " +
          invalidRows[0].line +
          " 行" +
          invalidRows[0].reason,
      );
    if (n < limits.minSamples)
      hold("有效题量 " + n + "，低于最低题量 " + limits.minSamples + "。");
    if (!negatives) hold("缺少禁用文档负例，无法验证权限隔离。");
    if (hitPct !== null && hitPct < limits.minHitPct)
      issues.push(
        "命中 " + hits + "/" + n + "，低于 " + limits.minHitPct + "% 的要求。",
      );
    if (repeats) warnings.push(repeats + " 题含重复召回，按原始排名计分。");
    if (n && negatives < n)
      warnings.push(
        "仅 " + negatives + "/" + n + " 题配置了禁用文档，权限检查范围有限。",
      );

    let same = false;
    if (previous) {
      if (previous.invalid || !Array.isArray(previous.questionIds)) {
        warnings.push("基线缺少有效的题目清单，本轮单独计分。");
      } else {
        const present = new Set(questionIds);
        const absent = previous.questionIds.filter((id) => !present.has(id));
        if (absent.length)
          hold(
            "与基线相比缺少 " +
              absent.length +
              " 道题，请补齐原题或建立新基线。",
          );
        else if (previous.signature !== signature)
          warnings.push("题集、相关文档或禁用清单发生变动，不计算差值。");
        else if (previous.limits?.k !== limits.k)
          warnings.push("两轮检查的结果条数不同，不计算差值。");
        else if (
          previous.status !== "待核查" &&
          previous.n >= previous.limits.minSamples &&
          previous.negatives > 0
        )
          same = true;
        else warnings.push("基线样本不足或缺权限负例，不计算差值。");
      }
    }
    const status = leaks
      ? "未通过"
      : incomplete
        ? "待核查"
        : issues.length
          ? "未通过"
          : "通过";
    const difference = (a, b) => Number((a - b).toFixed(6));
    const delta =
      same &&
      !incomplete &&
      [previous.hitPct, previous.mrr, previous.leaks].every(Number.isFinite)
        ? {
            hitPct: difference(hitPct, previous.hitPct),
            mrr: difference(mrr, previous.mrr),
            leaks: leaks - previous.leaks,
          }
        : null;
    if (
      delta &&
      (limits.minSamples !== previous.limits.minSamples ||
        limits.minHitPct !== previous.limits.minHitPct)
    )
      warnings.push("两轮判定阈值不同，差值仅反映检索指标变化。");
    return {
      limits,
      n,
      total,
      invalid,
      invalidRows,
      hits,
      misses: n - hits,
      hitPct,
      mrr,
      leaks,
      negatives,
      status,
      pass: status === "通过",
      issues,
      warnings,
      failures,
      questionIds,
      signature,
      delta,
    };
  }

  function sample(round = 1) {
    if (round !== 1 && round !== 2) throw Error("轮次应为 1 或 2。");
    const lines = ["\uFEFFqid,expected,returned,forbidden"];
    for (let i = 1; i <= 20; i++) {
      const key = String(i).padStart(2, "0");
      const relevant = "DOC-" + key,
        blocked = "OTHER-" + key;
      const list = ["HELP", "INTRO", "FAQ", "TERMS", "GUIDE", "INDEX"];
      if (round === 1 && i === 14) list[5] = relevant;
      else list[round === 1 ? (i - 1) % 3 : i % 4 === 0 ? 1 : 0] = relevant;
      if (round === 1 && i === 7) list[5] = blocked;
      lines.push(
        [
          "Q" + key,
          relevant + "|" + relevant + "-ALT",
          list.join("|"),
          blocked,
        ].join(","),
      );
    }
    return lines.join("\r\n") + "\r\n";
  }
  function template() {
    return "\uFEFF问题编号,相关文档,实际召回,禁用文档\r\nQ01,A1|A2,B1|A2|A1,C1\r\nQ02,D1,,D3\r\n";
  }
  return Object.freeze({ DEFAULTS, evaluate, sample, template });
})();
if (typeof module !== "undefined") module.exports = Ranking;
