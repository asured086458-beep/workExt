// FileSystemDirectoryHandle is structured-cloneable in IndexedDB, not chrome.storage.
export async function projectHandle(id, handle) {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open("jira-flow-projects", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("folders");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction("folders", handle === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("folders");
      const request = handle === undefined ? store.get(id) : handle ? store.put(handle, id) : store.delete(id);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}

const excluded = /^(?:\.|node_modules$|vendor$|build$|dist$|coverage$|out$|target$|deps$|generated$|pods$|__pycache__$|venv$|third[_-]?party$|secrets?$|credentials?$)/i;
const source = /\.(?:kt|kts|java|swift|m|mm|h|hpp|cpp|cc|c|cs|go|rs|dart|scala|groovy|py|rb|php|[cm]?[jt]sx?|vue|svelte|html|xml|css|scss|sql|lua|sh)$/i;
const privateFile = /(?:\.min\.|\.bundle\.|secret|credential|keystore|private[_-]?key|api[_-]?key|^local[._]|^env[._]|^config\.|^settings\.|^google-services\.|^googleService-Info\.)/i;
const sensitive = /(?:-----BEGIN [\w ]*PRIVATE KEY|(?:password|passwd|api[_-]?key|client[_-]?secret|access[_-]?token|authorization|secret[_-]?key)["']?\s*[:=]|Bearer\s+[\w.-]{10,}|(?:sk-|ghp_|AKIA)[\w-]{12,})/i;

export function normalizePath(value) {
  const path = value.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  if (!path && !value.trim()) return "";
  if (path.split("/").some(part => !part || excluded.test(part) || part.includes(":"))) {
    throw new Error("请输入项目内的相对子路径，不能使用绝对路径、隐藏目录、上级目录或构建目录。");
  }
  return path;
}

export async function openFolder(handle, path) {
  if (!handle || await handle.queryPermission({ mode: "read" }) !== "granted") {
    throw new Error("项目读取权限已失效，请重新授权或在设置中选择项目。");
  }
  try {
    for (const name of normalizePath(path).split("/").filter(Boolean)) {
      handle = await handle.getDirectoryHandle(name);
    }
    return handle;
  } catch {
    throw new Error("找不到项目子路径，请检查设置中的目录名称。");
  }
}

const related = {
  权限: "permission role owner", 转移: "transfer owner", 围栏: "fence geofence",
  开关: "switch toggle enabled", 登录: "login auth", 验证码: "verify code otp",
  账号: "account", 设备: "device", 分享: "share", 定位: "location gps", 轨迹: "track",
  蓝牙: "bluetooth ble", 连接: "connect", 地图: "map", 升级: "upgrade ota",
  推送: "push notification", 通知: "notification", 刷新: "refresh", 缓存: "cache"
};
const noise = new Set("app the and test for from this with 测试 步骤 问题 结果 预期 期望 实际 显示 进行 页面 操作 可以 无法 出现 正常 点击 进入 之后 仍然 检查".split(" "));
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });

function keywords({ summary, description }) {
  const terms = new Map();
  const add = (term, weight) => {
    if (!noise.has(term) && term.length >= 2 && term.length <= 70) {
      terms.set(term, Math.max(terms.get(term) || 0, weight));
    }
  };
  for (const [text, weight] of [[summary, 5], [description, 2]]) {
    const value = (text || "").toLowerCase();
    for (const term of value.match(/[a-z][a-z0-9_]{2,}/g) || []) add(term, weight + 2);
    for (const [chinese, english] of Object.entries(related)) {
      if (value.includes(chinese)) english.split(" ").forEach(term => add(term, weight));
    }
    for (const { segment } of segmenter.segment(value)) {
      if (/^[\u3400-\u9fff]+$/.test(segment)) add(segment, weight);
    }
  }
  return [...terms].sort((a, b) => b[1] - a[1]).slice(0, 32);
}

function bestExcerpt(path, text, terms) {
  if (!text || text.includes("\0") || /-----BEGIN [\w ]*PRIVATE KEY/.test(text)) return;
  const lower = text.toLowerCase();
  const filename = path.split("/").pop().toLowerCase();
  const matches = terms.filter(([word]) => lower.includes(word) || filename.includes(word));
  if (!matches.length) return;
  const score = value => matches.reduce((n, [word, weight]) => n + (value.includes(word) ? weight : 0), 0);
  const lines = text.split(/\r?\n/);
  let peak = 0, index = 0;
  const scores = lines.map(line => line.length > 500 || sensitive.test(line) ? 0 : score(line.toLowerCase()));
  for (let i = 0; i < scores.length; i++) {
    const value = scores[i] * 3 + (scores[i - 1] || 0) + (scores[i + 1] || 0);
    if (scores[i] && value > peak) {
      peak = value;
      index = i;
    }
  }
  const nameScore = score(filename);
  if (!peak && !nameScore) return;
  const start = Math.max(0, index - 8);
  const code = lines.slice(start, index + 13).map(line =>
    line.length > 500 || sensitive.test(line) ? "[已省略]" : line
  ).join("\n");
  if (!code.trim() || code.length > 3600) return;
  return { score: peak + nameScore * 3 + matches.length, path, startLine: start + 1, code };
}

export async function searchProject(root, path, issue, signal, progress = () => {}) {
  const terms = keywords(issue);
  const snippets = [];
  let files = 0, bytes = 0, entries = 0, skipped = 0, limited = false;
  if (!terms.length) return { files, snippets, skipped, limited };
  async function inspect(handle, relative) {
    try {
      const file = await handle.getFile();
      if (file.size > 384 * 1024) return;
      if (bytes + file.size > 48 * 1024 * 1024) {
        limited = true;
        return;
      }
      bytes += file.size;
      files++;
      const text = await file.text();
      signal.throwIfAborted();
      const excerpt = bestExcerpt(relative, text, terms);
      if (excerpt) {
        snippets.push(excerpt);
        snippets.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
        snippets.length = Math.min(snippets.length, 5);
      }
    } catch {
      signal.throwIfAborted();
      skipped++;
    }
  }
  const batch = [];
  async function flush() {
    signal.throwIfAborted();
    await Promise.all(batch.splice(0).map(([entry, relative]) => inspect(entry, relative)));
    progress(files);
  }
  async function walk(folder, prefix) {
    for await (const entry of folder.values()) {
      signal.throwIfAborted();
      if (limited || ++entries > 30000 || files >= 5000) {
        limited = true;
        return;
      }
      if (excluded.test(entry.name)) continue;
      const relative = prefix + entry.name;
      if (entry.kind === "directory") {
        await walk(entry, relative + "/");
      } else if (source.test(entry.name) && !privateFile.test(entry.name)) {
        batch.push([entry, relative]);
        if (batch.length === Math.min(12, 5000 - files)) await flush();
      }
    }
  }
  await walk(root, path ? path + "/" : "");
  await flush();
  signal.throwIfAborted();
  return { files, skipped, limited, snippets: snippets.map(({ path, startLine, code }) => ({ path, startLine, code })) };
}
