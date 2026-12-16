// 浏览器与 Node 共用。覆盖条件仅表示本次候选范围，不能替代厂商证据或实测。
const Catalog = (() => {
  const columns = {
    id: ["编号", "产品编号", "产品ID", "服务编号", "ID"],
    name: ["名称", "产品名称", "服务名称", "产品或服务名称"],
    line: ["产品线", "所属产品线"],
    type: ["类型", "类别"],
    capabilities: ["覆盖条件", "能力", "能力清单", "适用条件", "客户条件"],
    description: ["适用场景", "说明", "描述", "理由", "适用场景/理由"],
    requires: ["依赖编号", "依赖", "依赖ID"],
    excludes: ["互斥编号", "互斥", "互斥ID"],
    feature: ["功能说明", "功能描述", "主要功能", "功能", "服务内容"],
    boundary: ["技术边界", "能力边界", "限制", "限制条件", "使用限制"],
    source: ["来源", "出处", "来源链接", "参考资料", "资料链接", "产品网址", "URL"],
    quote: ["来源摘录", "原文摘录", "引文"],
  };
  const keys = Object.keys(columns);
  const extra = ["feature", "boundary", "source", "quote"];
  // 旧模板的八列和原有目录对象仍然有效。对外下载时使用扩展模板。
  const legacy = keys.filter((k) => !extra.includes(k));
  const headers = Object.freeze(legacy.map((key) => columns[key][0]));
  const extendedHeaders = Object.freeze(keys.map((key) => columns[key][0]));
  const limit = 100;
  const validText = (s) => typeof s === "string" && !!s && s.trim() === s;

  function validate(items) {
    if (!Array.isArray(items)) throw Error("产品与服务目录应为列表");
    if (items.length > limit) throw Error("目录最多支持 100 条，请按项目筛选后再导入");
    const map = new Map();
    for (const [i, item] of items.entries()) {
      if (!validText(item?.id) || /[|｜\r\n\t]/.test(item.id))
        throw Error("第 " + (i + 1) + " 条的编号缺失或含分隔符");
      const { id } = item;
      if (map.has(id)) throw Error("目录编号重复，请检查 " + id);
      for (const k of ["name", "line", "description"])
        if (!validText(item[k])) throw Error(id + " 请填写" + columns[k][0]);
      for (const k of extra) {
        if (item[k] === undefined || item[k] === "") continue;
        if (!validText(item[k]) || item[k].length > 4000)
          throw Error(id + " 的" + columns[k][0] + "应为不超过 4000 字的文本");
      }
      if (!["产品", "服务"].includes(item.type))
        throw Error(id + " 的类型请填写“产品”或“服务”");
      for (const k of ["capabilities", "requires", "excludes"]) {
        const values = item[k];
        if (
          !Array.isArray(values) ||
          (k === "capabilities" && !values.length) ||
          values.some((v) => !validText(v) || /[|｜\r\n\t]/.test(v))
        )
          throw Error(id + " 的" + columns[k][0] + "不完整，多项用 | 分隔");
        if (new Set(values).size !== values.length)
          throw Error(id + " 的" + columns[k][0] + "存在重复值");
      }
      map.set(id, item);
    }
    for (const item of items) {
      for (const k of ["requires", "excludes"]) {
        for (const ref of item[k]) {
          if (!map.has(ref))
            throw Error(item.id + " 的" + columns[k][0] + "不存在，请检查 " + ref);
        }
      }
    }

    // 检查每个条目的全部前置条件，包括间接依赖中不能同时选取的项目。
    const resolved = new Map();
    function closure(id, chain) {
      if (resolved.has(id)) return resolved.get(id);
      if (chain.includes(id))
        throw Error("目录存在循环依赖　" + [...chain, id].join(" → "));
      const needed = new Set([id]);
      for (const ref of map.get(id).requires)
        for (const child of closure(ref, [...chain, id])) needed.add(child);
      for (const a of needed) {
        const b = map.get(a).excludes.find((other) => needed.has(other));
        if (b) throw Error(id + " 的组合无法成立，" + a + " 与 " + b + " 互斥");
      }
      resolved.set(id, needed);
      return needed;
    }
    for (const id of map.keys()) closure(id, []);
    return items;
  }

  // CSV 支持双引号转义、逗号及跨行说明。OfficeIO 将 Excel 可见表用空行分隔。
  function* records(source, sep) {
    let row = [], cell = "", inQuotes = false, closed = false;
    let line = 1, start = 1;
    for (let i = 0; i <= source.length; i++) {
      const c = i < source.length ? source[i] : "\n";
      if (inQuotes) {
        if (c === '"') {
          if (source[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
            closed = true;
          }
        } else {
          if (c === "\n") line++;
          cell += c;
        }
      } else if (c === sep || c === "\n") {
        row.push(cell.trim());
        if (row.length > 512) throw Error("目录列数过多，请检查分隔符");
        cell = "";
        closed = false;
        if (c === "\n") {
          if (row.some(Boolean)) yield { row, line: start };
          else if (sep === "\t" && start > 1 && row.length === 1) return;
          row = [];
          start = ++line;
        }
      } else if (closed) {
        if (!/\s/.test(c)) throw Error("第 " + line + " 行引号后应为分隔符");
      } else if (c === '"' && !cell.trim()) {
        inQuotes = true;
        cell = "";
      } else {
        if (c === '"' && sep === ",") throw Error("第 " + line + " 行引号位置错误");
        cell += c;
      }
    }
    if (inQuotes) throw Error("第 " + start + " 行的双引号未闭合");
  }

  function positions(header) {
    const normalize = (s) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
    const names = header.map(normalize);
    return Object.fromEntries(keys.map((k) => {
      const aliases = [k, ...columns[k]].map(normalize);
      const indices = names.flatMap((name, i) => aliases.includes(name) ? [i] : []);
      if (indices.length > 1) throw Error("表头重复，请只保留一列" + columns[k][0]);
      if (!indices.length && !["requires", "excludes", ...extra].includes(k))
        throw Error("目录缺少“" + columns[k][0] + "”列，请参照模板填写");
      return [k, indices[0]];
    }));
  }

  function parse(text) {
    if (typeof text !== "string" || !text.trim())
      throw Error("目录为空，请选择含表头和数据的 CSV 或 Excel");
    if (/[\0\uFFFD]/.test(text)) throw Error("目录编码异常，请保存为 UTF-8 CSV 或 Excel");
    const source = text.replace(/^[\uFEFF \r\n]+/, "").replace(/\r\n?/g, "\n");
    const sep = source.split("\n", 1)[0].includes("\t") ? "\t" : ",";
    const items = [];
    let index, width;
    for (const { row, line } of records(source, sep)) {
      if (!index) {
        index = positions(row);
        width = row.length;
        continue;
      }
      if (items.length >= limit) throw Error("目录最多支持 100 条，请按项目筛选后再导入");
      // Excel 的空白尾列可能被省略，依赖和互斥默认留空。
      if (row.length > width || (sep === "," && row.length !== width))
        throw Error("第 " + line + " 行列数与表头不同，含逗号的说明请用双引号包围");
      const item = Object.fromEntries(keys.map((k) => [k, row[index[k]] || ""]));
      for (const k of extra) if (!item[k]) delete item[k];
      for (const k of ["capabilities", "requires", "excludes"])
        item[k] = item[k] ? item[k].split(/[|｜]/).map((v) => v.trim()) : [];
      items.push(item);
    }
    if (!items.length) throw Error("请在目录表头下至少填写一项产品或服务");
    return validate(items);
  }

  const cells = (item, fields = keys) =>
    fields.map((k) => Array.isArray(item[k]) ? item[k].join("|") : item[k] || "");
  function rows(items, full = false) {
    validate(items);
    const extended = full || items.some(i => extra.some(k => i[k]));
    return [(extended ? extendedHeaders : headers).slice(),
      ...items.map((item) => cells(item, extended ? keys : legacy))];
  }
  function same(a, b) {
    return !!a && !!b && JSON.stringify(cells(a)) === JSON.stringify(cells(b));
  }

  // 两个虚构交付组合的范围不同。名称、覆盖与依赖均为演练假设。
  function demo() {
    return parse([
      extendedHeaders.join(","),
      "BL-BASE,知识检索基础包（演练）,百炼,产品,混合检索|重排序,客服用故障码或口语查找维修手册（演练）。,,AZ-BASE,检索手册并重新排列候选结果。,检索效果需实测，权限配置另行实施。,模拟产品目录,",
      "AZ-BASE,企业搜索基础包（演练）,Azure,产品,混合检索|检索筛选,同类设备的不同型号需要分别查手册（演练）。,,BL-BASE,按关键词和设备型号筛选技术资料。,本次模拟报价未包含重排序服务。,模拟产品目录,",
      "BL-IMPL,知识库实施服务,百炼,服务,实施周期|检索筛选|成本预算,新建维修知识库并测算项目预算（演练）。,BL-BASE,AZ-IMPL,配置型号筛选规则，估算工期和费用。,依赖基础包，工期和成本需按实际数据复核。,模拟服务清单,",
      "AZ-IMPL,搜索集成实施服务,Azure,服务,实施周期|系统集成|性能容量,在现有客服系统内查询手册（演练）。,AZ-BASE,BL-IMPL,对接客服系统，用样本估算并发容量。,需确认接口权限，样本估算不能替代负载测试。,模拟服务清单,",
      "DOC,文档治理服务,通用,服务,导入限制|数据迁移,迁移旧版维修手册（演练）。,,,核对文档大小与格式，清理旧资料并抽查结果。,扫描件识别与人工纠错需单独评估。,模拟服务清单,",
      "GOV,访问控制实施服务,通用,服务,权限边界|合规审计,代理商和内部员工共用知识库（演练）。,,,划分访问范围，测试检索及引用权限并留存审计记录。,需提供角色和授权样本，实际隔离效果单独验收。,模拟服务清单,",
      "OPS,运维支持服务,通用,服务,运维支持|性能容量|可用性,客服高峰前扩容和故障演练（模拟）。,,,制定告警、扩容和恢复演习计划。,响应时限及服务等级需另行约定。,模拟服务清单,",
      "TRAIN,客服培训服务,通用,服务,用户培训,一线客服首次使用问答系统（演练）。,,,讲解提问方式、核对引用和反馈错误的流程。,仅含操作培训，知识内容维护另行安排。,模拟服务清单,",
    ].join("\n"));
  }

  return Object.freeze({ parse, validate, headers, rows, demo, same, limit });
})();
if (typeof module !== "undefined") module.exports = Catalog;
