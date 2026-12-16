const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const opt = (values, choice) =>
  values
    .map((x) => `<option ${x === choice ? "selected" : ""}>${esc(x)}</option>`)
    .join("");
const pill = (v, kind = "") => `<span class="pill ${kind}">${esc(v)}</span>`;
const stats = (rows) =>
  `<div class="stats">${rows.map(([n, l]) => `<div class="box"><b>${esc(n)}</b><small>${esc(l)}</small></div>`).join("")}</div>`;
const btn = (name, action, kind = "") =>
  `<button class="${kind}" onclick="${action}">${name}</button>`;
let timer,
  tab = 0;
function toast(t) {
  $("msg").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($("msg").textContent = ""), 4200);
}
function save(name, content) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        typeof content === "string"
          ? content
          : JSON.stringify(content, null, 2),
      ],
      { type: "text/plain;charset=utf-8" },
    ),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function loadJson(callback) {
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json";
  file.onchange = async () => {
    try {
      if (file.files[0].size > 6000000) throw Error();
      callback(JSON.parse(await file.files[0].text()));
    } catch {
      toast("导入失败，请检查文件类型、字段和大小（6 MB 以内）");
    }
  };
  file.click();
}
function navigate(n) {
  tab = n;
  render();
  window.scrollTo(0, 0);
}
function frame(view) {
  $("tabs").innerHTML = tabs
    .map((v, i) =>
      btn(`<i>0${i + 1}</i>${v}`, "go(" + i + ")", i === tab ? "active" : ""),
    )
    .join("");
  $("view").innerHTML = view;
}
function urlOk(s) {
  try {
    return ["http:", "https:"].includes(new URL(s).protocol);
  } catch {
    return false;
  }
}
const link = (url, label = "打开原文") =>
  Research.canonical(url)
    ? `<a href="${esc(url)}" target="_blank" rel="noreferrer">${label} ↗</a>`
    : "无有效网址";
const stamp = () => new Date().toLocaleTimeString("zh-CN", { hour12: false });
const clean = (s) =>
  String(s ?? "")
    .replaceAll("|", "｜")
    .replace(/[\n\r]/g, " ")
    .replaceAll("<", "＜")
    .replaceAll(">", "＞");
