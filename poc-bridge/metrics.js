// 可在浏览器和 Node.js 使用。仅保留聚合统计和错误行号，不返回请求原文。
const Metrics = (() => {
  const DEFAULTS = Object.freeze({
    label: "",
    p95Ms: 3000,
    maxErrorPct: 1,
    minSamples: 100,
  });
  const MAX_CHARS = 12_000_000;
  const MAX_ROWS = 150_000;
  const MAX_FIELDS = 128;
  const MAX_LABELS = 300;
  const MAX_MS = 86_400_000;

  // 只用未加引号的分隔符判断表头，支持 JMeter、自定义 CSV、Excel 导出的 TSV。
  function delimiterOf(text) {
    const counts = new Map([
      [",", 0],
      ["\t", 0],
      [";", 0],
    ]);
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') quoted = !quoted;
      else if (!quoted) {
        if (c === "\r" || c === "\n") break;
        if (counts.has(c)) counts.set(c, counts.get(c) + 1);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0][0];
  }

  function* records(csv) {
    if (typeof csv !== "string" || !csv.trim())
      throw Error("请导入含表头和样本的 UTF-8 CSV。");
    if (csv.length > MAX_CHARS)
      throw Error("文件超过 1200 万字符，请按时间段拆分。");
    if (csv.includes("\0") || csv.includes("\uFFFD"))
      throw Error("发现无效字符，请先将文件转成 UTF-8 格式。");
    const text = csv.replace(/^\uFEFF/, "").replace(/^(?:[ ]*\r?\n)+/, "");
    const sep = delimiterOf(text);
    let row = [],
      field = "",
      line = 1,
      start = 1,
      quoted = false,
      closed = false;
    for (let i = 0; i <= text.length; i++) {
      const c = i === text.length ? "\n" : text[i];
      if (field.length > 65536)
        throw Error("第 " + start + " 行字段过长，请去除请求正文。");
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            quoted = false;
            closed = true;
          }
        } else {
          if (c === "\n") line++;
          field += c;
        }
        continue;
      }
      if (c === sep || c === "\r" || c === "\n") {
        row.push(field.trim());
        if (row.length > MAX_FIELDS)
          throw Error("第 " + start + " 行列数过多，请保留必要的压测列。");
        field = "";
        closed = false;
        if (c !== sep) {
          if (row.length > 1 || row[0] !== "") yield { row, line: start };
          row = [];
          if (c === "\r" && text[i + 1] === "\n") i++;
          start = ++line;
        }
      } else if (closed) {
        if (!/\s/.test(c))
          throw Error("第 " + line + " 行引号结束后应紧跟分隔符。");
      } else if (c === '"') {
        if (field.trim()) throw Error("第 " + line + " 行引号位置不正确。");
        quoted = true;
        field = "";
      } else field += c;
    }
    if (quoted) throw Error("第 " + start + " 行存在未闭合的引号。");
  }

  function schema(header) {
    const keys = header.map((h) =>
      h
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s()\[\]_-]/g, ""),
    );
    function index(aliases, name) {
      const idx = keys
        .map((k, i) => (aliases.includes(k) ? i : -1))
        .filter((i) => i !== -1);
      if (idx.length > 1) throw Error("存在多个" + name + "列，请仅保留一个。");
      return idx[0] ?? -1;
    }
    const ms = index(
      [
        "elapsed",
        "elapsedms",
        "durationms",
        "responsetimems",
        "latencyms",
        "timems",
        "耗时毫秒",
        "响应时间毫秒",
        "响应时间ms",
        "耗时ms",
        "时长ms",
        "请求耗时ms",
        "请求耗时毫秒",
        "响应耗时ms",
        "响应耗时毫秒",
        "用时ms",
        "毫秒",
      ],
      "耗时",
    );
    if (ms < 0)
      throw Error(
        "缺少毫秒耗时列。使用 JMeter elapsed、duration_ms 或 耗时(ms)。",
      );
    const success = index(
      [
        "success",
        "successful",
        "ok",
        "passed",
        "issuccess",
        "是否成功",
        "成功",
        "成功标记",
        "断言成功",
      ],
      "成功标记",
    );
    const code =
      success < 0
        ? index(
            [
              "responsecode",
              "httpcode",
              "statuscode",
              "status",
              "httpstatus",
              "httpstatuscode",
              "code",
              "响应码",
              "状态码",
              "状态",
              "结果",
              "响应状态码",
            ],
            "响应状态",
          )
        : -1;
    if (success < 0 && code < 0)
      throw Error("缺少 success 成功标记或 responseCode 状态码。");
    const label = index(
      [
        "label",
        "接口",
        "接口名",
        "接口名称",
        "标签",
        "操作",
        "请求名称",
        "请求名",
        "场景",
        "事务",
        "name",
        "request",
        "operation",
        "endpoint",
        "sampler",
      ],
      "接口标签",
    );
    const timestamp = index(
      [
        "timestamp",
        "timestampms",
        "startms",
        "starttime",
        "starttimems",
        "时间戳",
        "时间戳毫秒",
        "时间戳ms",
        "开始时间",
        "开始时间ms",
        "请求时间",
      ],
      "开始时间",
    );
    return { ms, success, code, label, timestamp, size: header.length };
  }

  function decimal(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
    if (typeof v !== "string" || !/^\d+(?:\.\d+)?$/.test(v.trim())) return NaN;
    return Number(v);
  }

  function parseStart(str) {
    // 仅接受 Unix 毫秒或含时区的 ISO 时刻。10 位整数常代表 Unix 秒，不能当作毫秒计算吞吐。
    if (/^\d{13}$/.test(str)) return Number(str);
    if (
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i.test(
        str,
      )
    ) {
      const [year, month, day] = str.slice(0, 10).split("-").map(Number);
      if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day)
        return NaN;
      return Date.parse(str);
    }
    return NaN;
  }

  function outcome(v, explicit) {
    const flag = v.toLowerCase();
    if (
      ["true", "yes", "ok", "pass", "passed", "成功", "是", "通过"].includes(
        flag,
      )
    )
      return true;
    if (
      [
        "false",
        "no",
        "fail",
        "failed",
        "error",
        "timeout",
        "失败",
        "否",
        "超时",
        "未通过",
      ].includes(flag)
    )
      return false;
    if (explicit) return v === "1" ? true : v === "0" ? false : null;
    if (/^[1-5]\d\d$/.test(v)) return v[0] === "2";
    if (/^non http response code:/i.test(v)) return false;
    return null;
  }

  function bucket(label) {
    return {
      label,
      durations: [],
      failed: 0,
      first: Infinity,
      end: -Infinity,
      missingTimes: 0,
    };
  }

  function parse(csv) {
    const all = bucket(""),
      byLabel = new Map(),
      invalidRows = [];
    let cols,
      invalid = 0,
      total = 0;
    function reject(line, reason) {
      invalid++;
      if (invalidRows.length < 5) invalidRows.push({ line, reason });
    }
    for (const { row, line } of records(csv)) {
      if (!cols) {
        cols = schema(row);
        continue;
      }
      if (++total > MAX_ROWS) throw Error("单次最多处理 15 万行，请先分批。");
      if (row.length !== cols.size) {
        reject(line, "列数与表头不一致");
        continue;
      }
      const label = cols.label < 0 ? "未分组" : row[cols.label];
      const duration = decimal(row[cols.ms]);
      const ok = outcome(
        row[cols.success >= 0 ? cols.success : cols.code],
        cols.success >= 0,
      );
      if (!label || label.length > 160) {
        reject(line, "标签为空或超过 160 个字符");
        continue;
      }
      if (!(duration >= 0 && duration <= MAX_MS)) {
        reject(line, "耗时应为 0 至 86400000 毫秒");
        continue;
      }
      if (ok === null) {
        reject(line, "无法识别成功标记或响应码");
        continue;
      }
      if (!byLabel.has(label)) {
        if (byLabel.size >= MAX_LABELS)
          throw Error("接口标签超过 300 个，请先合并动态地址或分批导入。");
        byLabel.set(label, bucket(label));
      }
      const start = cols.timestamp >= 0 ? parseStart(row[cols.timestamp]) : NaN;
      for (const g of [all, byLabel.get(label)]) {
        g.durations.push(duration);
        if (!ok) g.failed++;
        if (!Number.isFinite(start)) g.missingTimes++;
        else {
          g.first = Math.min(g.first, start);
          g.end = Math.max(g.end, start + duration);
        }
      }
    }
    if (!cols || !total) throw Error("缺少数据行，请至少提供一条请求样本。");
    return {
      all,
      byLabel,
      invalid,
      invalidRows,
      total,
      source: cols.success >= 0 ? "成功标记" : "响应状态",
    };
  }

  function limitsOf(input) {
    const values = { ...DEFAULTS, ...input };
    const p95Ms = decimal(values.p95Ms),
      minSamples = decimal(values.minSamples),
      maxErrorPct = decimal(values.maxErrorPct);
    if (!(p95Ms > 0 && p95Ms <= MAX_MS))
      throw Error("P95 上限应在 0 至 86400000 毫秒之间且大于 0。");
    if (!(maxErrorPct >= 0 && maxErrorPct <= 100))
      throw Error("错误率上限应在 0 到 100 之间，单位为百分比。");
    if (
      !Number.isInteger(minSamples) ||
      minSamples < 1 ||
      minSamples > MAX_ROWS
    )
      throw Error("最低样本量应为 1 到 150000 的整数。");
    if (typeof values.label !== "string") throw Error("接口标签应为文本。");
    return { p95Ms, minSamples, maxErrorPct, label: values.label.trim() };
  }

  const round = (x, digits = 3) => Number(x.toFixed(digits));
  function summary(b, limits, invalid) {
    const { label, failed, durations: d } = b,
      n = d.length;
    d.sort((a, b) => a - b);
    const quantile = (p) => (n ? d[Math.ceil((p * n) / 100) - 1] : null);
    const p50 = quantile(50),
      p95 = quantile(95),
      p99 = quantile(99);
    const max = n ? d[n - 1] : null,
      mean = n ? round(d.reduce((a, v) => a + v, 0) / n) : null;
    const errorPct = n ? (100 * failed) / n : null;
    const rps =
      !b.missingTimes && b.end > b.first
        ? round((n * 1000) / (b.end - b.first), 6)
        : null;
    const issues = [],
      warnings = [];
    if (invalid)
      issues.push("文件含 " + invalid + " 行无效数据，需修正后重验。");
    if (n < limits.minSamples)
      issues.push(
        "有效样本 " + n + " 条，少于要求的 " + limits.minSamples + " 条。",
      );
    const insufficient = issues.length > 0;
    if (p95 !== null && p95 > limits.p95Ms)
      issues.push("P95 为 " + p95 + " ms，超过 " + limits.p95Ms + " ms。");
    if (errorPct !== null && errorPct > limits.maxErrorPct)
      issues.push(
        "错误率 " +
          round(errorPct, 5) +
          "%（" +
          failed +
          "/" +
          n +
          "），超过 " +
          limits.maxErrorPct +
          "%。",
      );
    if (n && rps === null)
      warnings.push(
        b.missingTimes
          ? "有 " + b.missingTimes + " 条样本缺少有效开始时间，无法计算吞吐量。"
          : "采样时间跨度为零，无法计算吞吐量。",
      );
    const status = insufficient ? "待核查" : issues.length ? "未通过" : "通过";
    return {
      label,
      n,
      failed,
      p50,
      p95,
      p99,
      max,
      mean,
      errorPct,
      rps,
      issues,
      warnings,
      status,
      pass: status === "通过",
    };
  }

  function compare(current, base) {
    if (!base) return null;
    if (
      base.label !== current.label ||
      !current.n ||
      !base.n ||
      base.status === "待核查" ||
      current.status === "待核查" ||
      ![base.p95, base.errorPct].every(Number.isFinite)
    ) {
      current.warnings.push("两轮接口范围不同或样本不足，暂不计算变化。");
      return null;
    }
    if (
      !current.label &&
      JSON.stringify([...current.labels].sort()) !==
        JSON.stringify(
          [...(Array.isArray(base.labels) ? base.labels : [])].sort(),
        )
    ) {
      current.warnings.push("两轮接口集合不同，无法直接比较。");
      return null;
    }
    if (!current.label && Array.isArray(base.groups)) {
      const mix = new Map(
        base.groups
          .filter((g) => g && typeof g.label === "string")
          .map((g) => [g.label, g.n / base.n]),
      );
      if (
        current.groups.some(
          (g) => Math.abs(g.n / current.n - mix.get(g.label)) > 0.01,
        )
      ) {
        current.warnings.push(
          "接口请求占比变化超过 1 个百分点，总体变化可能受负载构成影响，建议按接口比较。",
        );
      }
    }
    if (
      ["minSamples", "maxErrorPct", "p95Ms"].some(
        (key) => base.limits?.[key] !== current.limits[key],
      )
    ) {
      current.warnings.push("两轮验收阈值不同，仅比较原始指标。");
    }
    return {
      p95: round(current.p95 - base.p95),
      p95Pct:
        base.p95 > 0
          ? round((100 * (current.p95 - base.p95)) / base.p95)
          : null,
      errorPct: round(current.errorPct - base.errorPct, 6),
      rps: [current.rps, base.rps].every(Number.isFinite)
        ? round(current.rps - base.rps, 6)
        : null,
    };
  }

  function evaluate(csv, options = {}, previous = null) {
    const limits = limitsOf(options);
    const { all, byLabel, invalid, invalidRows, total, source } = parse(csv);
    const { label } = limits;
    const groups = Array.from(byLabel.values(), (b) =>
      summary(b, limits, invalid),
    );
    const selected = groups.find((g) => g.label === label);
    const result = selected
      ? {
          ...selected,
          warnings: [...selected.warnings],
          issues: [...selected.issues],
        }
      : summary(label ? bucket(label) : all, limits, invalid);
    Object.assign(result, {
      limits,
      groups,
      invalid,
      invalidRows,
      total,
      source,
      labels: [...byLabel.keys()],
    });
    if (!label && result.pass && groups.some((g) => !g.pass)) {
      result.warnings.push(
        "整体达标，但部分接口未达标或样本不足，请单独核查。",
      );
    }
    result.delta = compare(result, previous);
    return result;
  }

  function template() {
    return "\uFEFF时间戳(ms),接口名称,耗时(ms),是否成功\r\n1767225600000,审计查询,2290,是\r\n1767225600100,审计查询,4000,否\r\n";
  }

  // 固定负载和请求组成，仅模拟两次延迟与错误分布。样本未采集自任何客户。
  function sample(round = 1) {
    if (round !== 1 && round !== 2) throw Error("示例轮次应为 1 或 2。");
    const rows = [
      "\uFEFFtimeStamp,elapsed,label,responseCode,responseMessage,threadName,success,bytes",
    ];
    for (let i = 0; i < 300; i++) {
      const audit = i % 3 !== 2;
      const idx = audit
        ? Math.floor(i / 3) * 2 + (i % 3) + 1
        : Math.floor(i / 3) + 1;
      const start = 1767225600000 + (round - 1) * 86400000 + i * 150;
      const timeout = audit && idx % (round === 1 ? 50 : 200) === 0;
      const tail = audit && idx % (round === 1 ? 10 : 25) === 0;
      const ms = timeout
        ? 9000
        : tail
          ? (round === 1 ? 4100 : 3250) + idx * 3
          : audit
            ? (round === 1 ? 1500 : 860) + ((idx * 173) % 1290)
            : 400 + ((idx * 83) % 650);
      rows.push(
        [
          start,
          ms,
          audit ? "审计查询" : "资料下载",
          timeout ? 504 : 200,
          timeout ? "Gateway Timeout" : "OK",
          "组 1-" + (1 + (i % 50)),
          !timeout,
          timeout ? 0 : audit ? 4096 : 65536,
        ].join(","),
      );
    }
    return rows.join("\r\n") + "\r\n";
  }

  return Object.freeze({
    DEFAULTS,
    labels: (csv) => [...parse(csv).byLabel.keys()],
    evaluate,
    template,
    sample,
  });
})();
if (typeof module !== "undefined") module.exports = Metrics;
