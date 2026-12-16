// 浏览器内读写简化的 Office 开放 XML。仅提取指定的正文，不跟随外部关系，不运行宏或公式。
const OfficeIO = (() => {
  const enc = new TextEncoder();
  const utf = new TextDecoder("utf-8", { fatal: true });
  const mime =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const MAX_FILE = 16 * 1024 * 1024;
  const MAX_ENTRY = 8 * 1024 * 1024;
  const MAX_XML = 24 * 1024 * 1024;
  const MAX_CELLS = 100000;
  const MAX_CHARS = 4000000;
  function ensure(
    ok,
    reason = "Office 文件结构异常，请另存为标准 DOCX 或 XLSX 后重试",
  ) {
    if (!ok) throw new Error(reason);
  }
  function decode(bytes) {
    try {
      return utf.decode(bytes);
    } catch {
      throw new Error("无法按 UTF-8 解码，请另存为 UTF-8 文件后重试");
    }
  }
  const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
    return i;
  });
  function crc32(bytes) {
    let n = -1;
    for (const b of bytes) n = (n >>> 8) ^ crcTable[(n ^ b) & 255];
    return (n ^ -1) >>> 0;
  }

  // 从 ZIP 中央目录取偏移和校验值，兼容使用数据描述符的 Office 写入器。
  function archive(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (i) => view.getUint16(i, true);
    const u32 = (i) => view.getUint32(i, true);
    let end = bytes.length - 22;
    const min = Math.max(end - 65535, 0);
    while (
      end >= min &&
      (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
    )
      end--;
    ensure(
      end >= min,
      "无法打开压缩包，请检查文件是否加密、损坏或只有扩展名被修改",
    );
    ensure(!u32(end + 4) && u16(end + 8) === u16(end + 10));
    const count = u16(end + 10);
    let pos = u32(end + 16);
    ensure(
      count <= 2000 && pos + u32(end + 12) === end,
      "请使用较小的标准 Office 文件，暂不支持 ZIP64",
    );
    const parts = new Map();
    for (let i = 0; i < count; i++) {
      ensure(pos + 46 <= end && u32(pos) === 0x02014b50);
      const flags = u16(pos + 8);
      ensure(!(flags & 1), "无法读取加密文件");
      const method = u16(pos + 10),
        crc = u32(pos + 16),
        packed = u32(pos + 20),
        size = u32(pos + 24);
      const filenameSize = u16(pos + 28),
        offset = u32(pos + 42);
      const next = pos + 46 + filenameSize + u16(pos + 30) + u16(pos + 32);
      ensure(next <= end);
      const path = decode(bytes.subarray(pos + 46, pos + 46 + filenameSize));
      ensure(
        !parts.has(path) &&
          offset + 30 <= u32(end + 16) &&
          u32(offset) === 0x04034b50,
      );
      ensure(u16(offset + 8) === method && !(u16(offset + 6) & 1));
      const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
      ensure(start + packed <= u32(end + 16));
      ensure(
        decode(bytes.subarray(offset + 30, offset + 30 + u16(offset + 26))) ===
          path,
      );
      parts.set(path, {
        method,
        crc,
        size,
        bytes: bytes.subarray(start, start + packed),
      });
      pos = next;
    }
    ensure(pos === end);
    let budget = MAX_XML;
    async function xml(path) {
      const entry = parts.get(path);
      ensure(entry);
      ensure(
        entry.size <= MAX_ENTRY && (budget -= entry.size) >= 0,
        "正文过大，请拆分后导入",
      );
      let raw = entry.bytes;
      if (entry.method === 8) {
        let reader;
        try {
          reader = new Blob([raw])
            .stream()
            .pipeThrough(new DecompressionStream("deflate-raw"))
            .getReader();
        } catch {
          throw new Error("浏览器不支持内置解压，请升级浏览器或改用 TXT、CSV");
        }
        raw = new Uint8Array(entry.size);
        let n = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            ensure(n + value.length <= raw.length);
            raw.set(value, n);
            n += value.length;
          }
          ensure(n === raw.length);
        } catch {
          await reader.cancel().catch(() => {});
          throw new Error("文件解压失败，请检查文件或拆分后重试");
        }
      } else
        ensure(entry.method === 0, "不支持该压缩算法，请重新保存文件后重试");
      ensure(
        raw.length === entry.size && crc32(raw) === entry.crc,
        "文件校验失败，请重新导出源文件",
      );
      const text = decode(raw);
      ensure(
        !/<!DOCTYPE|<!ENTITY/i.test(text),
        "不支持含外部实体定义的 XML 文件",
      );
      const doc = new DOMParser().parseFromString(text, "application/xml");
      ensure(!doc.getElementsByTagNameNS("*", "parsererror").length);
      return doc;
    }
    return { has: (path) => parts.has(path), xml };
  }
  const all = (node, name) =>
    Array.from(node.getElementsByTagNameNS("*", name));
  const child = (node, name) =>
    Array.from(node.children).find((e) => e.localName === name);
  function readWord(doc) {
    const lines = [];
    const walker = doc.createTreeWalker(
      doc.documentElement,
      NodeFilter.SHOW_ELEMENT,
    );
    let line = "";
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n.namespaceURI !== doc.documentElement.namespaceURI) continue;
      switch (n.localName) {
        case "p":
          if (line.trim()) lines.push(line.trim());
          line = "";
          break;
        case "t":
          line += n.textContent;
          break;
        case "tab":
          line += "\t";
          break;
        case "br":
        case "cr":
          line += "\n";
          break;
      }
    }
    if (line.trim()) lines.push(line.trim());
    return lines.join("\n");
  }
  function visibleText(node) {
    const t = Array.from(node.children, (c) => {
      if (c.localName === "t") return c.textContent;
      if (c.localName === "r") return child(c, "t")?.textContent || "";
      return "";
    }).join("");
    return t.replace(/_x([a-f0-9]{4})_/gi, (_, x) =>
      String.fromCharCode(parseInt(x, 16)),
    );
  }
  function displayValue(cell, shared, dates, epoch) {
    const kind = cell.getAttribute("t");
    const raw = child(cell, "v")?.textContent ?? "";
    if (kind === "inlineStr") {
      const is = child(cell, "is");
      return is ? visibleText(is) : "";
    }
    if (!raw) return "";
    if (kind === "s") {
      ensure(/^\d+$/.test(raw) && shared[+raw] !== undefined);
      return shared[+raw];
    }
    if (kind === "b") return raw === "1" ? "TRUE" : "FALSE";
    if (
      (!kind || kind === "n") &&
      dates.has(+cell.getAttribute("s")) &&
      +raw >= 1 &&
      +raw < 2958466
    ) {
      const date = new Date(epoch + Math.round(+raw * 86400000)).toISOString();
      return date.slice(0, Number.isInteger(+raw) ? 10 : 19);
    }
    return raw;
  }
  async function readExcel(zip) {
    const workbook = await zip.xml("xl/workbook.xml");
    const epoch1904 = all(workbook, "workbookPr")[0]?.getAttribute("date1904");
    const epoch = /^(1|true)$/.test(epoch1904)
      ? Date.UTC(1904, 0, 1)
      : Date.UTC(1899, 11, 30);
    const rels = all(
      await zip.xml("xl/_rels/workbook.xml.rels"),
      "Relationship",
    );
    const sheets = all(workbook, "sheet");
    ensure(sheets.length <= 64, "请将文件拆分至每份 64 张工作表以内");
    let shared = [];
    if (zip.has("xl/sharedStrings.xml"))
      shared = all(await zip.xml("xl/sharedStrings.xml"), "si").map(
        visibleText,
      );
    const dates = new Set();
    if (zip.has("xl/styles.xml")) {
      const style = await zip.xml("xl/styles.xml");
      const formats = new Map(
        all(style, "numFmt").map((f) => [
          +f.getAttribute("numFmtId"),
          (f.getAttribute("formatCode") || "").slice(0, 512),
        ]),
      );
      const records = all(style, "cellXfs")[0]?.children || [];
      Array.from(records).forEach((xf, i) => {
        const fmt = +xf.getAttribute("numFmtId");
        const code = (formats.get(fmt) || "").replace(
          /"[^"]*"|\[[^\]]*\]/g,
          "",
        );
        if (
          [14, 15, 16, 17, 22].includes(fmt) ||
          (/y/i.test(code) && /[md]/i.test(code))
        )
          dates.add(i);
      });
    }
    let cells = 0,
      chars = 0;
    const groups = [];
    for (const sheet of sheets) {
      if (["hidden", "veryHidden"].includes(sheet.getAttribute("state")))
        continue;
      const rid = Array.from(sheet.attributes).find(
        (a) => a.localName === "id",
      )?.value;
      const rel = rels.find((r) => r.getAttribute("Id") === rid);
      if (!rel || !rel.getAttribute("Type")?.endsWith("/worksheet")) continue;
      if (rel.getAttribute("TargetMode") === "External") continue;
      const target = rel.getAttribute("Target") || "";
      const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
      ensure(
        /^xl\/worksheets\/[a-z0-9_.-]+\.xml$/i.test(path),
        "不支持此工作表路径",
      );
      const rows = [];
      const doc = await zip.xml(path);
      const hidden = (node) => /^(1|true)$/i.test(node.getAttribute("hidden"));
      const omitted = new Uint8Array(512);
      for (const range of all(doc, "col")) {
        if (hidden(range))
          omitted.fill(
            1,
            Math.max(0, +range.getAttribute("min") - 1),
            +range.getAttribute("max"),
          );
      }
      for (const row of all(doc, "row")) {
        if (hidden(row)) continue;
        const fields = [];
        for (const cell of row.children) {
          if (cell.localName !== "c") continue;
          const coord = /^([A-Z]{1,3})\d+$/.exec(cell.getAttribute("r") || "");
          const col = coord
            ? Array.from(coord[1]).reduce(
                (n, ch) => n * 26 + ch.charCodeAt(0) - 64,
                0,
              ) - 1
            : fields.length;
          ensure(
            col < 512 && ++cells <= MAX_CELLS,
            "工作表过大，请只保留相关列和数据行",
          );
          if (omitted[col]) continue;
          const value = displayValue(cell, shared, dates, epoch);
          chars += value.length;
          ensure(chars <= MAX_CHARS, "文本过长，请拆分工作表后导入");
          fields[col] = value.replace(/[\r\n\t]+/g, " ");
        }
        if (fields.some((x) => x?.trim())) {
          chars += fields.length;
          ensure(chars <= MAX_CHARS, "文本过长，请拆分工作表后导入");
          rows.push(fields.join("\t"));
        }
      }
      if (rows.length) groups.push(rows.join("\n"));
    }
    return groups.join("\n\n");
  }
  async function read(file) {
    ensure(
      file?.size > 0 && file.size <= MAX_FILE,
      "请选择非空、16 MiB 以内的文件",
    );
    const ext = String(file.name).toLowerCase().split(".").pop();
    ensure(
      ["txt", "md", "markdown", "csv", "tsv", "json", "docx", "xlsx"].includes(
        ext,
      ),
      "仅支持 DOCX、XLSX 和 UTF-8 文本、Markdown、JSON、CSV、TSV",
    );
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (ext !== "xlsx" && ext !== "docx") return decode(bytes);
    const zip = archive(bytes);
    const text =
      ext === "xlsx"
        ? await readExcel(zip)
        : readWord(await zip.xml("word/document.xml"));
    ensure(text.length <= MAX_CHARS, "文档过长，请拆分后重试");
    ensure(
      text.trim(),
      "未找到可提取的文字。请检查文件是否只有图片、隐藏表或未缓存公式",
    );
    return text;
  }

  // ZIP 以 STORE 模式写出。导出同步执行，便于在浏览器保存按钮中直接调用。
  function zipBlob(parts, type = mime) {
    let offset = 0;
    const payload = [],
      central = [];
    const bytesOf = (n) => new DataView(new ArrayBuffer(n));
    for (const [path, content] of parts) {
      const name = enc.encode(path),
        body = enc.encode(content);
      const local = bytesOf(30),
        dir = bytesOf(46);
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 33, true);
      local.setUint32(14, crc32(body), true);
      local.setUint32(18, body.length, true);
      local.setUint32(22, body.length, true);
      local.setUint16(26, name.length, true);
      dir.setUint32(0, 0x02014b50, true);
      dir.setUint16(4, 20, true);
      new Uint8Array(dir.buffer).set(new Uint8Array(local.buffer, 4), 6);
      dir.setUint32(42, offset, true);
      central.push(dir, name);
      payload.push(local, name, body);
      offset += 30 + name.length + body.length;
    }
    const tail = bytesOf(22);
    tail.setUint32(0, 0x06054b50, true);
    tail.setUint16(8, parts.length, true);
    tail.setUint16(10, parts.length, true);
    tail.setUint32(
      12,
      central.reduce((a, b) => a + b.byteLength, 0),
      true,
    );
    tail.setUint32(16, offset, true);
    return new Blob([...payload, ...central, tail], { type });
  }
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relsNs = "http://schemas.openxmlformats.org/package/2006/relationships";
  const relType =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const sanitize = (value) =>
    String(value ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF\uD800-\uDFFF]/gu, "");
  const escapeXML = (v) =>
    v
      .replace(/_x[0-9a-f]{4}_/gi, (s) => "_x005F_" + s.slice(1))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const clip = (s, n) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
  function sheetName(input, used) {
    const base =
      sanitize(input)
        .replace(/[\\/:?*\[\]\r\n\t]/g, " ")
        .trim()
        .replace(/^'+|'+$/g, "")
        .trim() || "工作表";
    let i = 1,
      suffix = "",
      name;
    do {
      name =
        clip(base, 31 - suffix.length)
          .replace(/'+$/g, "")
          .trimEnd() + suffix;
      suffix = " (" + ++i + ")";
    } while (used.has(name.toLowerCase()));
    used.add(name.toLowerCase());
    return name;
  }
  // Excel 列名从 A 延伸至 AA、AB 等。
  function column(i) {
    let name = "";
    for (let k = i + 1; k > 0; k = Math.floor((k - 1) / 26))
      name = String.fromCharCode(65 + ((k - 1) % 26)) + name;
    return name;
  }
  const displayWidth = (s) =>
    Array.from(s).reduce((w, c) => w + (c.codePointAt(0) > 255 ? 2 : 1), 0);
  function worksheet(rows, budget) {
    ensure(
      Array.isArray(rows) && rows.length && rows.every(Array.isArray),
      "请为导出提供表头与行数据",
    );
    const count = Math.max(
      1,
      rows.reduce((n, r) => Math.max(n, r.length), 1),
    );
    budget.cells += count * rows.length;
    ensure(
      count <= 512 && budget.cells <= MAX_CELLS,
      "导出上限为 512 列、10 万个单元格，请拆分后导出",
    );
    const widths = Array(count).fill(12);
    const data = rows.map((row) =>
      Array.from({ length: count }, (_, i) => {
        const raw = row[i];
        const numeric =
          typeof raw === "number" &&
          Number.isFinite(raw) &&
          (!Number.isInteger(raw) || Number.isSafeInteger(raw));
        const text = sanitize(raw);
        budget.chars += text.length;
        ensure(
          text.length <= 32767 && budget.chars <= MAX_CHARS,
          "导出超限，单元格不能超过 32767 字符，总计不超过 400 万字符",
        );
        const lines = text.split("\n").map(displayWidth);
        widths[i] = Math.min(56, Math.max(widths[i], Math.max(...lines) + 5));
        return { numeric, text, lines };
      }),
    );
    const last = column(count - 1) + rows.length;
    const cols = widths
      .map(
        (w, i) =>
          `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`,
      )
      .join("");
    const body = data
      .map((row, i) => {
        let maxLines = 1;
        const cells = row
          .map(({ numeric, text, lines }, j) => {
            maxLines = Math.max(
              maxLines,
              lines.reduce(
                (n, len) => n + Math.max(1, Math.ceil(len / (widths[j] - 3))),
                0,
              ),
            );
            const style = i === 0 ? 1 : 2 + ((i - 1) % 2) + (numeric ? 2 : 0);
            const addr = column(j) + (i + 1);
            // 用户字符串始终采用内联文本，含 =、+、- 或 @ 的值绝不成为公式。
            return numeric
              ? `<c r="${addr}" s="${style}" t="n"><v>${text}</v></c>`
              : `<c r="${addr}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXML(text)}</t></is></c>`;
          })
          .join("");
        const height = Math.min(400, Math.max(i ? 28 : 32, maxLines * 17 + 10));
        return `<row r="${i + 1}" ht="${height}" customHeight="1">${cells}</row>`;
      })
      .join("");
    return (
      declaration +
      `<worksheet xmlns="${main}"><sheetPr><tabColor rgb="FF0C776D"/><pageSetUpPr fitToPage="1"/></sheetPr>
      <dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="24"/><cols>${cols}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${last}"/>
      <pageMargins left="0.3" right="0.3" top="0.55" bottom="0.55" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`
    );
  }
  const styles =
    declaration +
    `<styleSheet xmlns="${main}">
    <fonts count="2"><font><sz val="11"/><color rgb="FF183748"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>
    <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF163C52"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDF6F5"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    ${[2, 0, 3, 0, 3].map((fill, index) => `<xf numFmtId="0" fontId="${index ? 0 : 1}" fillId="${fill}" borderId="0" xfId="0" applyFill="1" applyAlignment="1" applyFont="1"><alignment horizontal="${index >= 3 ? "right" : "left"}" vertical="center" indent="1" wrapText="1"/></xf>`).join("")}</cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;
  function xlsx(sheets) {
    ensure(
      Array.isArray(sheets) && sheets.length && sheets.length <= 64,
      "请导出 1 至 64 张工作表",
    );
    const used = new Set(["history"]),
      budget = { cells: 0, chars: 0 };
    const names = sheets.map((s) => sheetName(s.name, used));
    const content = (path, kind) =>
      `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
    const link = (id, type, target) =>
      `<Relationship Id="rId${id}" Type="${relType}/${type}" Target="${target}"/>`;
    const rels = (nodes) =>
      declaration + `<Relationships xmlns="${relsNs}">${nodes}</Relationships>`;
    const parts = [
      [
        "[Content_Types].xml",
        declaration +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${content("xl/workbook.xml", "sheet.main")}${content("xl/styles.xml", "styles")}${names.map((_, i) => content("xl/worksheets/sheet" + (i + 1) + ".xml", "worksheet")).join("")}</Types>`,
      ],
      ["_rels/.rels", rels(link(1, "officeDocument", "xl/workbook.xml"))],
      [
        "xl/workbook.xml",
        declaration +
          `<workbook xmlns="${main}" xmlns:r="${relType}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((name, i) => `<sheet name="${escapeXML(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
      ],
      [
        "xl/_rels/workbook.xml.rels",
        rels(
          names
            .map((_, i) =>
              link(i + 1, "worksheet", "worksheets/sheet" + (i + 1) + ".xml"),
            )
            .join("") + link(names.length + 1, "styles", "styles.xml"),
        ),
      ],
      ["xl/styles.xml", styles],
      ...sheets.map(({ rows }, i) => [
        "xl/worksheets/sheet" + (i + 1) + ".xml",
        worksheet(rows, budget),
      ]),
    ];
    return zipBlob(parts);
  }
  return { read, xlsx, zipBlob };
})();
if (typeof module !== "undefined") module.exports = OfficeIO;
