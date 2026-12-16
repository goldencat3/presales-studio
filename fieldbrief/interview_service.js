// 由访谈弹窗在本次授权后调用。只向同源服务发送选定录音或编辑后的纪要。
const InterviewService = (() => {
  const session = () => document.body.dataset.research;
  const available = () => (Team.online || !!session()) && !proj().noExternal;

  async function request(path = "", { body, key, ext } = {}) {
    if (proj().noExternal) throw Error("项目已限制外发，请使用本地分句。");
    if (!available()) throw Error("请打开本机调研版或团队版。");
    const headers = session() ? { "X-Research-Session": session() } : {};
    if (key) {
      if (!session() || !/^[!-~]{8,512}$/.test(key))
        throw Error("请检查本次使用的 OpenAI 密钥格式。");
      headers.Authorization = "Bearer " + key;
    }
    if (ext) {
      headers["Content-Type"] = "application/octet-stream";
      headers["X-Interview-Format"] = ext;
      headers["X-Interview-Consent"] = "true";
    } else if (body) headers["Content-Type"] = "application/json";
    let response, data;
    try {
      response = await fetch("/api/interview" + path, {
        method: body ? "POST" : "GET", body, headers,
        credentials: "same-origin", cache: "no-store", redirect: "error",
      });
      data = await response.json();
    } catch {
      throw Error("访谈服务连接中断，请检查服务状态，避免重复提交。");
    }
    if (!response.ok)
      throw Object.assign(Error(data.error || "访谈服务未能完成请求。"), { status: response.status });
    return data;
  }

  async function transcribe(file, key) {
    const ext = file.name.split(".").pop().toLowerCase();
    return (await request("/transcribe", { body: file, key, ext })).text;
  }

  async function generate(text, key) {
    const body = JSON.stringify({ text, consent: true });
    return (await request("/analyze", { body, key })).rows;
  }

  return Object.freeze({ available, config: () => request(), transcribe, generate });
})();
