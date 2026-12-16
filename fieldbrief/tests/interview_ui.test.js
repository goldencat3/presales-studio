const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const code = fs.readFileSync(require.resolve("../interview_ui.js"), "utf8");

function fixture(service, authorized = true) {
  const p = { id: "A", owner: "售前甲", questions: [{ id: "Q01" }, { id: "Q03" }] };
  const fields = {
    meetingName: { value: "客户访谈 · 今天" },
    meetingText: { value: "", focus() {} },
    meetingAudio: { files: [] },
  };
  const form = {
    elements: fields, isConnected: true, dataset: {},
    querySelectorAll: () => Object.values(fields),
    querySelector: () => ({}),
    replaceChildren() { this.isConnected = false; },
  };
  const dialogs = [], prompts = [], values = {};
  const nodes = {
    "#dialogform": form,
    "#pop": { open: true, addEventListener() {} },
    "#meetingConfig": {}, "#meetingAI": {}, "#meetingProgress": {}, "#err": {},
  };
  const ui = vm.runInNewContext(code + "\nInterviewUI", {
    InterviewService: service,
    proj: () => p,
    $: (selector) => nodes[selector],
    h: String, day: (n) => n === 7 ? "下周" : "今天",
    row: (...s) => s.join(" "), note: String, chip: String,
    columns: (...s) => s.join(" "),
    btn: (text, cmd) => text + " " + cmd,
    panel: (title, body) => title + body,
    opt: (label, key, value) => {
      if (key === "meetingKey") fields.meetingKey = { value: "" };
      values[key] = value;
      return label + " " + value;
    },
    modal: (title, body, label, save) => dialogs.push({ title, body, save }),
    change: (text, fn) => fn(p),
    pick: (allowed, cb) => cb("设备维护手册每天更新。", "初访.docx"),
    confirm: (text) => {
      prompts.push(text);
      return authorized;
    },
  });
  return {
    p, fields, nodes, values, prompts, form, dialogs,
    act: (x) => ui.action(p, x),
    panel: () => ui.panel(p),
    current: () => dialogs.at(-1),
    save: (sel) => dialogs.at(-1).save({ ...values, ...sel }),
  };
}

const api = {
  available: () => true,
  config: async () => ({ ready: true, personal: false }),
};

test("本地分句保留客户原话和数字，允许勾选修改，新增记录全为需追问", async () => {
  const f = fixture();
  assert.match(f.panel(), /离线/);
  await f.act("open");
  assert.match(f.current().body, /本机调研版/);
  f.fields.meetingText.value = "代理商不能查看折扣。响应时间不超过 2.5 秒。\n客服需要培训。";
  await f.act("local");
  assert.match(f.current().title, /3 条/);
  assert.equal(f.values.quote1, "响应时间不超过 2.5 秒。");
  assert.match(f.values.method0, /测试账号/);
  assert.match(f.values.method1, /负载/);
  f.save({ accept0: "on", accept1: "on", method1: "核对计时数据", followup0: "哪些部门？" });
  assert.equal(f.p.questions.map((q) => q.id).join("/"), "Q01/Q03/Q02/Q04");
  const [q, second] = f.p.questions.slice(2);
  assert.equal(q.answer, "代理商不能查看折扣。");
  assert.equal(q.priority, "必须");
  assert.equal(q.followup, "哪些部门？");
  assert.equal(q.owner, f.p.owner);
  assert.equal(q.due, "下周");
  assert.equal(q.state, "需追问");
  assert.equal(q.revision, 1);
  assert.equal(q.protocol, "manual");
  assert.equal(q.by, "");
  assert.equal(second.method, "核对计时数据");
  assert.ok(!JSON.stringify(f.p).includes("客服需要培训"));
  assert.equal(f.prompts.length, 0);
});

test("导入纪要后不允许伪造客户原话、空选或缺失验收方法", async () => {
  const f = fixture();
  await f.act("open");
  await f.act("document");
  assert.equal(f.fields.meetingName.value, "初访.docx");
  await f.act("local");
  assert.throws(() => f.save({ accept0: "on", quote0: "每小时更新" }), /原文/);
  assert.throws(() => f.save({}), /勾选/);
  assert.throws(() => f.save({ accept0: "on", method0: "" }), /方法/);
  assert.equal(f.p.questions.length, 2);
  f.save({ accept0: "on", quote0: "每天更新" });
  assert.equal(f.p.questions[2].ref, "初访.docx");
  assert.equal(f.p.questions[2].answer, "每天更新");
});

test("取消费用提示后录音和正文都不发送，非法录音与超长正文在本地阻止", async () => {
  const f = fixture({
    ...api, transcribe: assert.fail, generate: assert.fail,
  }, false);
  await f.act("open");
  f.fields.meetingText.value = "确认客户需求。";
  await f.act("generate");
  f.fields.meetingAudio.files = [{ name: "会议.mp3", size: 88 }];
  await f.act("transcribe");
  assert.equal(f.prompts.length, 2);
  assert.ok(f.prompts.every((s) => s.includes("费用")));
  f.fields.meetingAudio.files = [{ name: "会议.mp3", size: 24 * 1024 * 1024 + 1 }];
  await assert.rejects(f.act("transcribe"), /24 MiB/);
  f.fields.meetingAudio.files = [{ name: "会议.png", size: 8 }];
  await assert.rejects(f.act("transcribe"), /录音/);
  f.fields.meetingText.value = "字".repeat(50001);
  await assert.rejects(f.act("generate"), /5 万/);
  await assert.rejects(f.act("local"), /5 万/);
  assert.equal(f.prompts.length, 2);
});

test("临时密钥只用于授权调用，先转写再编辑，生成只传修改后的正文", async () => {
  const calls = [];
  const f = fixture({
    ...api,
    config: async () => ({ ready: false, personal: true }),
    transcribe: async (file, key) => {
      calls.push([file.name, key]);
      return "不应保留的转写片段。";
    },
    generate: async (text, key) => {
      calls.push([text, key]);
      return [
        { quote: text, question: "范围？", standard: "不得越权", method: "角色核对", followup: "谁可看？", priority: "必须" },
        { quote: "虚构引文", question: "伪造" },
      ];
    },
  });
  await f.act("open");
  f.fields.meetingAudio.files = [{ name: "演练.m4a", size: 10 }];
  await assert.rejects(f.act("transcribe"), /API Key/);
  f.fields.meetingKey.value = "only-in-dialog";
  await f.act("transcribe");
  assert.equal(f.fields.meetingText.value, "不应保留的转写片段。");
  f.fields.meetingText.value = "资料不能越权。";
  await f.act("generate");
  assert.deepEqual(calls, [["演练.m4a", "only-in-dialog"], ["资料不能越权。", "only-in-dialog"]]);
  assert.match(f.current().body, /已剔除/);
  assert.equal(f.prompts.length, 2);
  f.save({ accept0: "on" });
  assert.equal(f.p.questions[2].answer, "资料不能越权。");
  assert.doesNotMatch(JSON.stringify(f.p), /only-in-dialog|转写片段|虚构引文/);
});

test("服务端已配置时不索取密钥，关闭后迟到的响应不会切换界面或写入项目", async () => {
  let done;
  const f = fixture({
    ...api,
    generate: (text, key) => {
      assert.equal(key, "");
      return new Promise((resolve) => { done = resolve; });
    },
  });
  await f.act("open");
  assert.ok(!f.fields.meetingKey);
  f.fields.meetingText.value = "客服查询。";
  const pending = f.act("generate");
  await f.act("generate");
  assert.equal(f.prompts.length, 1);
  f.nodes["#pop"].open = false;
  done([]);
  await pending;
  assert.equal(f.dialogs.length, 1);
  assert.equal(f.p.questions.length, 2);
});

test("AI 服务失败后保留编辑内容，可直接改用本地分句", async () => {
  const f = fixture({ ...api, generate: async () => { throw Error("暂不可用"); } });
  await f.act("open");
  f.fields.meetingText.value = "需要迁移历史手册。";
  await assert.rejects(f.act("generate"), /暂不可用/);
  assert.equal(f.fields.meetingText.disabled, false);
  await f.act("local");
  assert.match(f.current().body, /规则草稿/);
  assert.equal(f.values.quote0, "需要迁移历史手册。");
  assert.equal(f.prompts.length, 1);
});
