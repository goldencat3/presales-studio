// 工作区存储。独立文件走浏览器，团队模式以服务器版本为准。
const Team = (() => {
  const online = document.body.dataset.team === "true";
  let version = 0,
    key = "",
    user = { name: "我", role: "admin" },
    memory = null,
    persist = true;
  async function api(url, data, method) {
    const res = await fetch("/api/" + url, {
      method: method || (data ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(method === "PUT" ? { "If-Match": String(version) } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      cache: "no-store",
    });
    let reply;
    try {
      reply = await res.json();
    } catch {
      throw Error(
        "请在项目目录使用 python server.py 启动团队服务，或下载后直接打开 HTML。",
      );
    }
    if (!res.ok)
      throw Object.assign(Error(reply.error || "请求失败"), {
        status: res.status,
      });
    return reply;
  }
  async function open(id) {
    key = (document.body.dataset.demoRepo ? "presales-demo-" : "presale-v2-") + id;
    if (online) user = (await api("me")).user;
    else {
      try {
        localStorage.setItem(key + "test", "1");
        localStorage.removeItem(key + "test");
        persist = true;
        user.name = localStorage.getItem("presale.user") || "我";
      } catch {
        persist = false;
      }
    }
    return user;
  }
  function read() {
    return persist
      ? JSON.parse(localStorage.getItem(key) || "null")
      : memory?.[key];
  }
  async function load() {
    const result = online ? await api("workspace") : read();
    version = result?.version || 0;
    return result?.data || null;
  }
  async function write(data, note) {
    if (user.role === "viewer") throw Error("当前账号仅可查看和导出。");
    if (online) {
      version = (await api("workspace", { data, note }, "PUT")).version;
      return;
    }
    const current = read();
    if ((current?.version || 0) !== version)
      throw Object.assign(Error("其他窗口刚刚更新了工作区"), { status: 409 });
    const record = { version: version + 1, data };
    if (persist) {
      try {
        localStorage.setItem(key, JSON.stringify(record));
      } catch {
        throw Error(
          "浏览器空间不足，未保存。请导出备份、缩小资料或使用团队版。",
        );
      }
    } else {
      memory ??= {};
      memory[key] = record;
    }
    version++;
  }
  return {
    api,
    open,
    load,
    write,
    online,
    get user() {
      return user;
    },
    get version() {
      return version;
    },
    get persist() {
      return persist;
    },
  };
})();
