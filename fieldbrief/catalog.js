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
  };
  const keys = Object.keys(columns);
  const headers = Object.freeze(keys.map((key) => columns[key][0]));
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
      if (!indices.length && !["requires", "excludes"].includes(k))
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
      for (const k of ["capabilities", "requires", "excludes"])
        item[k] = item[k] ? item[k].split(/[|｜]/).map((v) => v.trim()) : [];
      items.push(item);
    }
    if (!items.length) throw Error("请在目录表头下至少填写一项产品或服务");
    return validate(items);
  }

  function rows(items) {
    return [headers.slice(), ...validate(items).map((item) =>
      keys.map((k) => Array.isArray(item[k]) ? item[k].join("|") : item[k]),
    )];
  }

  // 两个虚构交付组合的范围不同。名称、覆盖与依赖均为演练假设。
  function demo() {
    return parse([
      headers.join(","),
      "BL-BASE,知识检索基础包（演练）,百炼,产品,混合检索|重排序,模拟方案含故障码与口语检索、候选结果重排，效果需实测。,,AZ-BASE",
      "AZ-BASE,企业搜索基础包（演练）,Azure,产品,混合检索|检索筛选,模拟方案按产品型号筛选手册，本次报价范围未包含重排序。,,BL-BASE",
      "BL-IMPL,知识库实施服务,百炼,服务,实施周期|检索筛选|成本预算,演练交付按型号配置筛选规则，估算上线工期和使用成本。,BL-BASE,AZ-IMPL",
      "AZ-IMPL,搜索集成实施服务,Azure,服务,实施周期|系统集成|性能容量,演练交付将搜索接入客服系统，并用样本估算并发容量。,AZ-BASE,BL-IMPL",
      "DOC,文档治理服务,通用,服务,导入限制|数据迁移,演练交付核对文档大小与格式，清理旧手册并抽检迁移结果。,,",
      "GOV,访问控制实施服务,通用,服务,权限边界|合规审计,演练交付梳理代理商和内部员工的资料范围，测试检索与引用权限并留存审计记录。,,",
      "OPS,运维支持服务,通用,服务,运维支持|性能容量|可用性,演练交付制定告警、扩容与恢复演习计划，实际服务等级需另行确认。,,",
      "TRAIN,客服培训服务,通用,服务,用户培训,演练交付面向客服讲解提问方式、核对引用和反馈错误的流程。,,",
    ].join("\n"));
  }

  return Object.freeze({ parse, validate, headers, rows, demo });
})();
if (typeof module !== "undefined") module.exports = Catalog;
