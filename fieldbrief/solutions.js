// 仅按本项目的目录声明做选型初筛。覆盖率与客户原话的关键词匹配分别计算。
const Solutions = (() => {
  const unique = (list) => [...new Set(list)];
  const normalize = (text) => String(text || "").normalize("NFKC").toLowerCase();
  const stop = new Set(
    "需要 希望 支持 客户 项目 服务 产品 系统 提供 使用 解决 方案 可以 如何 是否 进行 实现 我们 一个 以及 相关".split(" "),
  );
  function terms(text) {
    const found = new Set();
    for (const word of normalize(text).match(/[\p{Script=Han}]+|[a-z][a-z0-9+#.-]*/gu) || []) {
      if (/^[a-z]/.test(word)) {
        if (word.length > 1) found.add(word);
      } else {
        for (let i = 1; i < word.length; i++) {
          const pair = word.slice(i - 1, i + 1);
          if (!stop.has(pair)) found.add(pair);
        }
      }
    }
    return found;
  }

  function context(items, tests, brief) {
    const query = terms(brief);
    const catalog = new Map();
    for (const item of items) {
      const capabilities = new Set(item.capabilities || []);
      const text = [item.name, item.description, ...capabilities].join(" ");
      catalog.set(item.id, {
        ...item,
        capabilities,
        text: normalize(text),
        requires: item.requires || [],
        excludes: item.excludes || [],
        matches: [...terms(text)].filter((term) => query.has(term)),
      });
    }
    const criteria = tests.map((test) => ({
      field: test.field,
      must: !!test.must,
      weight: Number(test.weight) > 0 ? Number(test.weight) : 1,
    }));

    const fields = new Set(criteria.map((t) => t.field));

    // 依赖闭包只算一次。循环依赖和下架的必需项均不可用于自动搭配。
    const packs = new Map();
    function expand(id, visiting = new Set()) {
      if (packs.has(id)) return packs.get(id);
      const item = catalog.get(id);
      if (!item || visiting.has(id)) return null;
      visiting.add(id);
      const group = new Set([id]);
      for (const dependency of item.requires) {
        const sub = expand(dependency, visiting);
        if (!sub) {
          packs.set(id, null);
          visiting.delete(id);
          return null;
        }
        for (const dep of sub) group.add(dep);
      }
      visiting.delete(id);
      packs.set(id, group);
      return group;
    }

    function inspect(ids) {
      const selected = new Set(ids);
      const rows = [], issues = [], lines = new Set(), hits = new Set();
      const byField = new Map();
      for (const id of selected) {
        const row = catalog.get(id);
        if (!row) {
          issues.push("目录中找不到 " + id + "，请重新选取。");
          continue;
        }
        rows.push(row);
        if (row.line !== "通用") lines.add(row.line);
        for (const field of row.capabilities) {
          if (!fields.has(field)) continue;
          if (!byField.has(field)) byField.set(field, []);
          byField.get(field).push(id);
        }
        for (const term of row.matches) hits.add(term);
        for (const dep of row.requires) {
          if (!selected.has(dep))
            issues.push(row.name + " 还需要 " + (catalog.get(dep)?.name || dep) + "。");
        }
        for (const other of row.excludes) {
          if (selected.has(other)) {
            const pair = [row.name, catalog.get(other)?.name || other].sort();
            issues.push(pair.join(" 和 ") + " 互斥，不能同时选用。");
          }
        }
      }
      if (lines.size > 1) issues.push("不能跨产品线搭配，请保留一条产品线及通用项。");
      if (!rows.some((r) => r.type === "产品")) issues.push("请至少选择一款核心产品。");
      if (!issues.length && rows.some((r) => !expand(r.id)))
        issues.push("目录存在循环依赖，请先核对依赖关系。");
      let weight = 0, total = 0;
      const missing = [];
      const coverage = criteria.map((test) => {
        const covers = byField.get(test.field) || [];
        total += test.weight;
        if (covers.length) weight += test.weight;
        else if (test.must) missing.push(test.field);
        return covers;
      });
      // 一个英文术语相当于两个中文词片。重复提及不加分，避免服务越堆越多。
      let fit = 0;
      for (const term of hits) fit += /^[a-z]/.test(term) ? 2 : 1;
      // 专门依赖该核心产品的配套比通用服务更易落地，但仍需有新增匹配或覆盖。
      const cost = rows.reduce((sum, row) => sum +
        (row.type === "服务" && row.requires.includes(rows[0].id) ? 0.75 : 1.5), 0);
      return {
        ids: [...selected], rows, issues: unique(issues), line: [...lines][0] || "通用",
        total, weight, coverage, missing, hits, fit, cost,
      };
    }
    return { catalog, criteria, expand, inspect };
  }

  // 仅展示双方原文中连续出现的短语，不将检索用的“故障”“障码”分别展示。
  function examples(candidate, brief) {
    const text = candidate.rows.map((r) => r.text).join(" ");
    const question = normalize(brief);
    const words = [];
    for (const term of candidate.hits) {
      let phrase = term;
      if (!/^[a-z]/.test(term)) {
        const start = question.indexOf(term);
        while (phrase.length < 12) {
          const end = question[start + phrase.length];
          if (!end || !/\p{Script=Han}/u.test(end) || !text.includes(phrase + end)) break;
          phrase += end;
        }
      }
      words.push(phrase);
    }
    const best = [];
    for (const word of words.sort((a, b) => b.length - a.length)) {
      if (!best.some((other) => other.includes(word))) best.push(word);
      if (best.length === 3) break;
    }
    return best.map((word) => "“" + word + "”").join("、");
  }

  function explain(candidate, criteria, brief) {
    const { missing, coverage, hits, issues } = candidate;
    const covered = criteria.filter((_, i) => coverage[i].length).map((t) => t.field);
    const parts = [];
    if (issues.length) parts.push("当前组合存在搭配问题，请先调整。");
    if (criteria.length) {
      parts.push(covered.length
        ? "目录覆盖 " + covered.length + "/" + criteria.length + " 项，包括" +
          covered.slice(0, 3).join("、") + "。"
        : "目录未覆盖当前评价条件。");
      if (missing.length) parts.push("未覆盖的必须项有" + missing.join("、") + "。");
      else if (criteria.some((t) => t.must)) parts.push("目录已覆盖全部必须项。");
    } else {
      parts.push("尚未设置评价维度，未评分。");
    }
    if (!String(brief || "").trim()) parts.push("尚未填写客户问题，需确认适用场景。");
    else if (!hits.size) parts.push("与客户问题没有直接匹配的关键词，请核实适用场景。");
    else {
      parts.push("与客户问题匹配的关键词有" + examples(candidate, brief) + "。");
    }
    return parts.join("");
  }

  function evaluate(items, tests, brief, ids) {
    const { criteria, inspect } = context(items, tests, brief);
    const c = inspect(ids);
    // 无评价维度时 0 仅作数值占位，界面显示“未评分”。不能将接近满分舍入为全覆盖。
    const score = !c.total ? 0 : c.weight === c.total ? 100 :
      Math.min(99.9, Math.round(c.weight / c.total * 1000) / 10);
    return {
      score, missing: c.missing, coverage: c.coverage,
      reason: explain(c, criteria, brief), issues: c.issues,
    };
  }

  // 必须项缺口优先，其次总覆盖权重。仅在两者相同时以文字匹配和组合规模排序。
  function compare(a, b) {
    return a.missing.length - b.missing.length || b.weight - a.weight ||
      (b.fit - b.cost) - (a.fit - a.cost) ||
      a.ids.length - b.ids.length;
  }

  function recommend(items, tests, brief) {
    const { catalog, criteria, expand, inspect } = context(items, tests, brief);
    const options = [];
    const services = [...catalog.values()].filter((r) => r.type === "服务");
    for (const product of catalog.values()) {
      if (product.type !== "产品") continue;
      const base = expand(product.id);
      if (!base) continue;
      const seed = inspect(base);
      if (seed.issues.length) continue;
      let best = [seed];
      // 每次只保留八个不同的可行组合，给后续可能互斥的服务留出替代路径。
      // 核心产品的依赖自动带入，不能借另一款产品的专属服务伪造第二套方案。
      for (const service of services) {
        const pack = expand(service.id);
        if (!pack || [...pack].some((id) => catalog.get(id).type === "产品" && !base.has(id)))
          continue;
        const next = [...best];
        for (const current of best) {
          if (current.ids.includes(service.id)) continue;
          const added = inspect([...current.ids, ...pack]);
          if (!added.issues.length && compare(added, current) < 0) next.push(added);
        }
        const seen = new Set();
        best = next.sort(compare).filter((candidate) => {
          const key = JSON.stringify([...candidate.ids].sort());
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 8);
      }
      if (best[0].weight || best[0].fit) options.push(best[0]);
    }
    options.sort(compare);
    if (!options.length) return [];
    const first = options[0];
    const distinct = options.slice(1).filter((other) =>
      !other.ids.includes(first.ids[0]) && !first.ids.includes(other.ids[0]));
    const second = distinct.find((item) => item.line !== first.line) || distinct[0];
    return [first, second].filter(Boolean).map((c) => ({
      name: c.rows[0].name + (c.rows.length > 1 ? " + " + (c.rows.length - 1) + " 项配套" : ""),
      items: c.ids,
      reason: explain(c, criteria, brief),
    }));
  }

  return Object.freeze({ recommend, evaluate });
})();
if (typeof module !== "undefined") module.exports = Solutions;
