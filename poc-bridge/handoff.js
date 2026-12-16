// 交接只接收约定字段。访谈修订号由 Fieldbrief 维护，验收版本由 PoC 独立维护。
const Handoff = (() => {
  const fields = Object.freeze({
    title: "需求名称",
    raw: "客户原话或问题",
    standard: "验收条件",
    method: "验证方法",
    priority: "优先级",
    confirmed: "确认记录",
    source: "问题与出处",
  });
  const keys = Object.keys(fields);
  const validRevision = (n) => Number.isSafeInteger(n) && n > 0;
  const nonempty = (s) => typeof s === "string" && !!s.trim();
  // 兼容旧版空出处产生的尾空格及浏览器表单的换行转换。
  const normalize = (v) => typeof v === "string" ? v.trim().replace(/\r\n?/g, "\n") : v;
  const sameText = (a, b) => normalize(a) === normalize(b);
  function parse(packet) {
    if (
      packet?.type !== "fieldbrief-handoff-2" ||
      !nonempty(packet.id) ||
      !Array.isArray(packet.items) ||
      !packet.items.length
    )
      throw Error("请选择带有项目编号的 Fieldbrief 交接单");
    const ids = new Set();
    if (packet.noExternal !== undefined && typeof packet.noExternal !== "boolean")
      throw Error("交接单的资料隐私设置无效");
    const incoming = packet.items.map((t) => {
      if (!nonempty(t?.id) || ids.has(t.id.trim()) || t.id !== t.id.trim())
        throw Error("访谈编号缺失、含首尾空格或重复");
      ids.add(t.id);
      if (
        !nonempty(t.question) ||
        !["standard", "answer", "by"].every((k) => typeof t[k] === "string") ||
        (t.method !== undefined && typeof t.method !== "string") ||
        (t.ref != null && typeof t.ref !== "string") ||
        (t.priority !== undefined && !["必须", "建议"].includes(t.priority)) ||
        (t.revision !== undefined && !validRevision(t.revision))
      )
        throw Error(t.id + " 的访谈内容、优先级或修订号无效");
      const confirmed = t.state === "已确认" && t.answer.trim() && t.standard.trim();
      const imported = {
        title: t.question.length > 34 ? t.question.slice(0, 34) + "…" : t.question,
        raw: t.answer.trim() || t.question,
        confirmed: confirmed ? t.by.trim() : "",
        standard: t.standard.trim(),
        method: (t.method || "").trim(),
        source: ("Fieldbrief · " + t.id + " · " + t.question + " " + (t.ref || "")).trim(),
        priority: t.priority || "必须",
      };
      return {
        ...imported,
        qid: t.id,
        interviewRevision: t.revision,
        interviewQuestion: t.question,
        imported,
        ...(packet.solution ? { protocol: t.protocol === "retrieval-v1" ? "retrieval-v1" : "manual" } : {}),
      };
    });
    if (packet.solution === undefined) return { incoming };
    if (incoming.some(r => !r.confirmed)) throw Error("方案验证只接受已确认的需求。请先与客户核对条件。");
    return { incoming, solution: solutionSnapshot(packet.solution, incoming) };
  }
  const read = packet => parse(packet).incoming;

  // 仅保留方案验收所需字段。要求交接清单和每条实施说明一一对应。
  function solutionSnapshot(s, rows) {
    const short = value => nonempty(value) && value.length <= 256;
    const text = value => typeof value === "string" && value.length <= 8000;
    if (!s || !short(s.id) || s.id.trim() !== s.id || !short(s.name) || !validRevision(s.version)
      || !text(s.summary) || !Array.isArray(s.components) || !s.components.length
      || s.components.length > 500 || !s.components.every(short)
      || !Array.isArray(s.items) || !s.items.length)
      throw Error("方案名称、产品清单、说明或版本无效。请重新导出方案。");
    const ids = new Set(rows.map(r => r.qid).filter(Boolean));
    if (s.items.length !== ids.size) throw Error("方案和需求数量不一致");
    const items = s.items.map(item => {
      if (!ids.delete(item?.qid) || !nonempty(item.approach) || !text(item.approach) || !text(item.risks))
        throw Error("方案与需求编号不匹配，或缺少对应的实施说明");
      return {qid:item.qid, approach:item.approach.trim(), risks:item.risks.trim()};
    });
    items.sort((a,b) => a.qid < b.qid ? -1 : a.qid > b.qid ? 1 : 0);
    return {
      id:s.id, name:s.name.trim(), version:s.version, summary:s.summary.trim(),
      components:s.components.map(v => v.trim()), items,
    };
  }

  // 一个方案槽位可保留多个验证项目。新版必须重新执行，重复导入不抹掉本地复测记录。
  function prepare(projects, packet) {
    const {incoming, solution} = parse(packet);
    const prior = projects.filter(p => p.transfer === packet.id);
    if (prior.some(p => p.solution?.id !== solution?.id))
      throw Error("该交接编号已关联其他方案或普通访谈，请核对来源");
    const latest = prior.reduce((item, p) =>
      !item || p.solution?.version > item.solution?.version ? p : item, null);
    if (!solution || !latest) return {incoming, solution, existing:latest};
    if (solution.version < latest.solution.version)
      throw Error("旧版方案已停止接收，请使用最新版本。历史报告仍可在项目列表查看。");
    const originals = new Map(latest.rows.filter(r => r.qid).map(r => [r.qid, r]));
    for (const row of incoming) {
      const last = originals.get(row.qid);
      if (last?.interviewRevision && (!row.interviewRevision || row.interviewRevision < last.interviewRevision))
        throw Error("交接单包含旧版访谈，请先核对需求修订号");
    }
    if (solution.version > latest.solution.version) return {incoming, solution, previous:latest};
    const changed = incoming.some(row => {
      const last = originals.get(row.qid);
      return !last || row.interviewRevision !== last.interviewRevision ||
        row.protocol !== last.protocol || !sameText(row.interviewQuestion, last.interviewQuestion) ||
        keys.some(k => !sameText(row.imported[k], last.imported?.[k]));
    });
    if (changed || !!packet.demo !== !!latest.demo ||
        JSON.stringify(solution) !== JSON.stringify(solutionSnapshot(latest.solution, latest.rows)))
      throw Error("同版方案的内容发生变化，请在 Fieldbrief 保存新版后再验证");
    return {incoming, solution, existing:latest};
  }

  const value = (r, k) => k === "method" ? r[k] ?? "" : r[k];
  function review(project, incoming) {
    if (project.solution) throw Error("方案验证项目需整版接收，不能逐项覆盖");
    const previous = new Map(project.rows.filter((r) => r.qid).map((r) => [r.qid, r]));
    const changes = [];
    for (const next of incoming) {
      const old = previous.get(next.qid);
      if (!old) {
        changes.push({ next, checked: true });
        continue;
      }
      const last = old.imported || {};
      const revision = next.interviewRevision;
      const prior = old.interviewRevision;
      const changed = keys.filter((k) => !sameText(value(last, k), value(next, k)));
      const questionChanged = old.interviewQuestion !== undefined &&
        !sameText(old.interviewQuestion, next.interviewQuestion);
      // 出处可单独更正。正文、优先级和确认记录不能借相同修订号覆盖。
      let conflict = "";
      if (prior && revision < prior)
        conflict = "旧版交接单，已保留较新的记录";
      else if (prior && !revision && changed.length)
        conflict = "缺少修订号，无法覆盖已编号的访谈";
      else if (
        prior && revision === prior &&
        (questionChanged || changed.some((k) => k !== "source"))
      )
        conflict = "同一修订号的内容不一致，请回到 Fieldbrief 核对并生成新版";
      if (conflict) {
        changes.push({ old, next, conflict });
        continue;
      }
      if (!changed.length && !questionChanged) {
        // 内容回到原值时仍允许推进修订号，避免夹在两版之间的旧文件倒灌。
        if (revision && revision !== prior)
          changes.push({ old, next, stampOnly: true, checked: true });
        continue;
      }
      const local = keys.filter((k) => !sameText(value(last, k), value(old, k)));
      const differences = keys.filter((k) => changed.includes(k) || local.includes(k));
      const downgrade = old.priority === "必须" && next.priority === "建议";
      const inactive = old.basis && !project.docs.some((d) => d.id === old.basis && d.active);
      const sameApproval = next.confirmed &&
        (sameText(next.confirmed, last.confirmed) || sameText(next.confirmed, old.confirmed));
      let reason = "";
      if (inactive) reason = "引用条款已停用或缺失，请更换或解除引用后重新确认。";
      else if (old.type !== "功能") reason = "请复核计算门槛和书面条件，重新登记确认记录。";
      else if (!next.confirmed) reason = "请补齐客户答复、验收条件和确认记录。";
      else if (local.length || sameApproval)
        reason = "请核对新条件，并重新登记客户确认记录。";
      changes.push({
        old, next, local, differences, downgrade, reason,
        checked: !local.length && !downgrade && !inactive && changed.some((k) => k !== "source"),
      });
    }
    return changes;
  }

  // 只修改工作区草稿，不触碰原始快照、历史轮次、负责人、排期或数值门槛。
  function apply(project, changes, createRow) {
    if (!changes.length) throw Error("请勾选至少一条可接收的变更");
    if (changes.some((c) => c.conflict)) throw Error("存在版本冲突，无法应用");
    for (const { next, old, stampOnly, reason } of changes) {
      if (!old) {
        project.rows.push(createRow(next, project));
        continue;
      }
      const r = project.rows.find((r) => r.qid === next.qid);
      if (stampOnly) {
        r.interviewRevision = next.interviewRevision;
        r.interviewQuestion = next.interviewQuestion;
        continue;
      }
      r.ver++;
      Object.assign(r, next);
      if (reason) r.confirmed = "";
      r.reviewNote = reason || "";
    }
    project.sign = null;
    if (changes.some((c) => !c.stampOnly)) project.advice = [];
  }
  return Object.freeze({ read, prepare, solutionSnapshot, review, apply, fields, validRevision, sameText });
})();
if (typeof module !== "undefined") module.exports = Handoff;
