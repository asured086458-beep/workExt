import { configuration, origins, complete, decision, dueDate, messagesFor } from "./ai.js";
import { jiraPage } from "./jira.js";
import { projectHandle, normalizePath, openFolder, searchProject } from "./project.js";

const $ = id => document.getElementById(id);
const footer = document.querySelector("footer");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const defaults = { jira: $("jira").value, endpoint: "", key: "", model: "", auto: false };
let settings = (await chrome.storage.local.get("connection")).connection;
let savedFolder = settings?.project ? await projectHandle(settings.project.id).catch(() => null) : null;
let selectedFolder = savedFolder;
let snippets = [];
let current, issue, advice, controller, signature, pending;
let revision = 0, polling = false, applying = false;

function message(id, value = "", warn = false) {
  $(id).textContent = value;
  $(id).classList.toggle("warn", warn);
}

function explain(error) {
  if (error.name === "TimeoutError") return "AI 请求超时，请稍后重试。";
  if (error instanceof TypeError) return "请检查地址格式、站点授权、网络与服务可用性。";
  return error.message;
}

function reset() {
  revision++;
  controller?.abort();
  snippets = [];
  $("sources").hidden = $("reauthorize").hidden = true;
  $("snippets").replaceChildren();
  $("preview").textContent = "";
  current = issue = advice = signature = pending = null;
  applying = false;
  $("action").disabled = false;
  $("active").hidden = $("result").hidden = footer.hidden = true;
  $("empty").hidden = false;
  $("analyze").disabled = true;
  $("analyzeLabel").textContent = "分析当前问题";
  message("notice");
  message("feedback");
}

function showSettings(open) {
  reset();
  $("settings").hidden = !open;
  $("home").hidden = open;
  $("setup").disabled = $("refresh").disabled = open;
  $("cancel").hidden = $("clear").hidden = !settings;
  $("mode").textContent = settings?.auto && (!settings.project || settings.project.autoCode) ? "自动分析" : "手动分析";
  message("configNotice");
  for (const key of Object.keys(defaults)) {
    const value = (settings || defaults)[key];
    $(key)[key === "auto" ? "checked" : "value"] = value;
  }
  selectedFolder = savedFolder;
  renderFolder(settings?.project);
  document.querySelector("main").scrollTop = 0;
  if (!open) poll();
}

function renderFolder(project) {
  $("folder").textContent = selectedFolder?.name || project?.name || "未选择项目";
  $("forget").hidden = $("projectOptions").hidden = !selectedFolder && !project;
  $("projectPath").value = project?.path || "";
  $("autoCode").checked = Boolean(project?.autoCode);
  message("projectNotice", project && !selectedFolder ? "目录授权不可用，请重新选择文件夹。" : "", true);
}

$("choose").onclick = async () => {
  try {
    selectedFolder = await window.showDirectoryPicker({ id: "jira-project", mode: "read" });
    renderFolder();
  } catch (error) {
    if (error.name !== "AbortError") message("projectNotice", "无法选择文件夹，请检查 Chrome 的本地文件访问权限。", true);
  }
};
$("forget").onclick = () => {
  selectedFolder = null;
  renderFolder();
};
$("endpoint").oninput = $("projectPath").oninput = $("jira").oninput = () => {
  $("autoCode").checked = false;
};
$("reauthorize").onclick = async () => {
  try {
    if (await savedFolder?.requestPermission({ mode: "read" }) === "granted") {
      reset();
      poll();
      return;
    }
  } catch { /* A moved or deleted folder must be selected again. */ }
  message("sourceStatus", "请在设置中重新选择项目文件夹。", true);
};

async function removeUnused(keep = []) {
  const { origins: granted } = await chrome.permissions.getAll();
  const unused = (granted || []).filter(origin => !keep.includes(origin));
  if (unused.length) await chrome.permissions.remove({ origins: unused });
}

async function configure(test) {
  if (!$("settings").reportValidity()) return;
  const values = Object.fromEntries(Object.keys(defaults).map(k => [k, $(k).value]));
  values.auto = $("auto").checked;
  try {
    const next = configuration(values);
    const sites = origins(next);
    const requested = test ? origins({ ...next, jira: next.endpoint }) : sites;
    const grant = chrome.permissions.request({ origins: requested });
    for (const el of $("settings").elements) el.disabled = true;
    if (!await grant) throw new Error("未获得站点访问权限。");
    if (test) {
      message("configNotice", "正在发送测试消息，不包含 Jira 信息…");
      await complete(next, [{ role: "user", content: "Reply OK." }], new AbortController().signal);
      message("configNotice", "连接成功。请保存配置后使用。");
    } else {
      const previous = settings?.project;
      if (!$("projectOptions").hidden) {
        const path = normalizePath($("projectPath").value);
        await openFolder(selectedFolder, path);
        const id = selectedFolder === savedFolder ? previous.id : crypto.randomUUID();
        if (id !== previous?.id) await projectHandle(id, selectedFolder);
        next.project = { id, name: selectedFolder.name, path, autoCode: $("autoCode").checked };
      }
      await chrome.storage.local.set({ connection: next });
      settings = next;
      savedFolder = selectedFolder;
      if (previous && previous.id !== next.project?.id) await projectHandle(previous.id, null);
      await removeUnused(sites);
      showSettings(false);
    }
  } catch (error) {
    message("configNotice", explain(error), true);
    $("configNotice").scrollIntoView({ block: "nearest" });
  } finally {
    if (test) await removeUnused(settings ? origins(settings) : []);
    for (const el of $("settings").elements) el.disabled = false;
  }
}

$("settings").onsubmit = event => { event.preventDefault(); configure(false); };
$("test").onclick = () => configure(true);
$("setup").onclick = () => showSettings(true);
$("cancel").onclick = () => showSettings(false);
$("clear").onclick = async () => {
  if (!confirm("清除本机保存的密钥、配置、项目引用和站点授权？")) return;
  if (settings.project) await projectHandle(settings.project.id, null);
  savedFolder = null;
  await chrome.storage.local.remove("connection");
  await removeUnused();
  settings = null;
  showSettings(true);
};
$("refresh").onclick = () => { reset(); poll(); };

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function run(tab, args) {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: jiraPage, args: [{ jira: settings.jira, ...args }]
  });
  const data = injection?.result;
  if (data?.error) throw new Error(data.error);
  return data;
}

async function onIssue(mode, extra = {}) {
  const tab = await activeTab();
  if (!current || tab?.id !== current.tabId) throw new Error("已切换标签页，请重新读取。");
  const data = await run(tab, { mode, ...current.identity, ...extra });
  if (!data) throw new Error("未找到原问题，请刷新后重试。");
  return data;
}

// Require a stable key and title across two probes while Jira replaces the detail pane.
async function poll() {
  if (polling || !$("settings").hidden || document.hidden) return;
  polling = true;
  const token = revision;
  try {
    const tab = await activeTab();
    let identity;
    if (tab?.url && new URL(tab.url).origin === new URL(settings.jira).origin) {
      identity = await run(tab, { mode: "probe" });
    }
    if (token !== revision) return;
    if (!identity) {
      if (current || pending) reset();
      $("waiting").textContent = "请在 " + new URL(settings.jira).host + " 打开问题详情。若已打开，请检查站点授权或刷新页面。";
      return;
    }
    const id = JSON.stringify([tab.id, identity]);
    if (id === signature) return;
    if (pending !== id) {
      reset();
      pending = id;
      $("waiting").textContent = "正在识别 " + identity.key + "…";
      setTimeout(poll, 350);
      return;
    }
    signature = id;
    current = { tabId: tab.id, identity };
    $("active").hidden = false;
    $("empty").hidden = true;
    $("issueKey").textContent = identity.key;
    $("summary").textContent = identity.summary;
    $("status").textContent = identity.status;
    $("preview").textContent = "正在读取…";
    document.querySelector("main").scrollTop = 0;
    loadIssue(token);
  } catch {
    if (token !== revision) return;
    reset();
    $("waiting").textContent = "无法读取此页，请检查 Jira 站点权限或重新保存设置。";
  } finally {
    polling = false;
  }
}

async function loadIssue(token) {
  message("notice", "正在读取问题和可用流程…");
  try {
    const data = await onIssue("read");
    if (token !== revision) return;
    issue = data;
    $("status").textContent = issue.state;
    const project = settings.project;
    if (project) {
      $("sources").hidden = false;
      $("projectName").textContent = [project.name, project.path].filter(Boolean).join("/");
      controller = new AbortController();
      const { signal } = controller;
      message("notice");
      message("sourceStatus", "正在本机查找相关源码…");
      try {
        const root = await openFolder(savedFolder, project.path);
        const result = await searchProject(root, project.path, issue, signal, files => {
          if (token === revision) message("sourceStatus", "正在本机检索，已读 " + files + " 个文件…");
        });
        if (token !== revision) return;
        snippets = result.snippets;
        const note = (result.limited ? "已到检索上限。" : "") + (result.skipped ? "有文件无法读取。" : "");
        const found = snippets.length ? "匹配 " + snippets.length + " 个代码片段" : "未匹配到源码，仅依据工单分析";
        message("sourceStatus", "已读 " + result.files + " 个文件，" + found + "。" + note, !snippets.length || !!note);
        for (const snippet of snippets) {
          const item = document.createElement("details");
          const title = document.createElement("summary");
          const pre = document.createElement("pre");
          title.textContent = snippet.path + ":" + snippet.startLine;
          pre.textContent = snippet.code.split("\n").map((line, i) => (i + snippet.startLine) + "  " + line).join("\n");
          item.append(title, pre);
          $("snippets").append(item);
        }
      } catch (error) {
        if (token !== revision) return;
        message("sourceStatus", "项目读取失败，未发送分析请求。" + explain(error), true);
        $("reauthorize").hidden = !savedFolder;
        $("preview").textContent = "请检查项目路径和目录权限。";
        return;
      }
    }
    $("preview").textContent = JSON.stringify(JSON.parse(messagesFor(issue, snippets)[1].content), null, 2);
    $("analyze").disabled = false;
    const auto = settings.auto && (!project || project.autoCode) && !document.hidden;
    $("analyzeLabel").textContent = snippets.length ? "结合项目代码分析" : "分析当前问题";
    message("notice", auto ? "" : "请核对预览，点击分析会将以上内容发送至 " + new URL(settings.endpoint).host + "。");
    if (auto) analyze();
  } catch (error) {
    if (token === revision) message("notice", explain(error) + " 请点击顶部刷新。", true);
  }
}

async function analyze() {
  if (!issue || applying || $("analyze").disabled) return;
  const token = revision;
  $("analyze").disabled = $("result").hidden = footer.hidden = true;
  $("analyzeLabel").textContent = "正在分析…";
  message("notice", "正在核对复现信息和流转条件…");
  controller = new AbortController();
  try {
    await onIssue("probe");
    if (token !== revision) return;
    const raw = await complete(settings, messagesFor(issue, snippets), controller.signal);
    if (token !== revision) return;
    advice = decision(raw, issue.transitions);
    const recommended = issue.transitions.find(t => t.id === advice.id);
    const label = t => t.name + (t.to ? " → " + t.to : "");
    $("action").replaceChildren(new Option("请选择流程", ""),
      ...issue.transitions.map(t => new Option(label(t), t.id)));
    $("action").value = advice.id;
    $("suggestion").textContent = recommended?.name || "请人工选择";
    $("destination").textContent = recommended?.to ? "→ " + recommended.to : "";
    $("analysis").textContent = advice.analysis;
    $("reason").textContent = advice.reason;
    $("result").hidden = false;
    message("notice", !issue.transitions.length ? "未读取到可用流程。可尝试打开 Jira 流程菜单或表单后点击顶部刷新。" : "");
    updateDraft();
  } catch (error) {
    if (token === revision) message("notice", explain(error), true);
  } finally {
    if (token === revision) {
      $("analyze").disabled = false;
      $("analyzeLabel").textContent = "重新分析";
    }
  }
}

function updateDraft() {
  message("feedback");
  const action = issue.transitions.find(t => t.id === $("action").value);
  $("apply").disabled = $("draft").hidden = footer.hidden = !action;
  if (!action) return;
  const selected = action.id === advice.id ? advice : {};
  $("priority").value = selected.priority || "";
  $("report").value = selected.report || "";
  $("date").value = dueDate(selected.days ?? null);
  $("comment").value = selected.comment || "";
  $("features").hidden = !action.options.feature;
  $("parent").value = selected.feature?.[0] || "";
  $("child").value = selected.feature?.[1] || "";
  $("apply").textContent = action.screen ? "打开流程并预填" : "预填已打开的表单";
  if (!action.screen) message("feedback", "请手动打开对应表单。没有表单的流程可能立即提交，请谨慎操作。", true);
}

async function apply() {
  const action = issue.transitions.find(t => t.id === $("action").value);
  if (!action || applying || !$("date").reportValidity()) return;
  const token = revision;
  applying = $("apply").disabled = $("analyze").disabled = $("action").disabled = true;
  const values = {
    priority: $("priority").value.trim(), report: $("report").value, date: $("date").value,
    comment: $("comment").value.trim(), feature: [$("parent").value.trim(), $("child").value.trim()]
  };
  const params = { action, values, issueId: issue.issueId };
  message("feedback", "等待 Jira 流程表单…");
  try {
    let response = await onIssue("open", params);
    for (let i = 0; response.waiting && i < 16; i++) {
      await pause(400);
      if (token !== revision) return;
      response = await onIssue(response.menu ? "menu" : "fill", { ...params, finalAttempt: i === 15 });
    }
    if (token !== revision) return;
    if (response.waiting) throw new Error("未检测到对应表单，请手动打开后再点预填。");
    const { filled, skipped } = response;
    const summary = filled.length ? "已填入或匹配 " + filled.join("、") + "。" : "未改动字段。";
    message("feedback", summary + (skipped.length ? "请手动检查 " + skipped.join("、") + "。" : "") + "尚未提交。", !!skipped.length);
  } catch (error) {
    if (token === revision) message("feedback", explain(error), true);
  } finally {
    if (token === revision) applying = $("apply").disabled = $("analyze").disabled = $("action").disabled = false;
  }
}

$("analyze").onclick = analyze;
$("action").onchange = updateDraft;
$("apply").onclick = apply;
chrome.tabs.onActivated.addListener(poll);
document.addEventListener("visibilitychange", poll);
setInterval(poll, 1500);
showSettings(!settings);
