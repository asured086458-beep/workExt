import { BAIDU_ORIGIN } from "./baidu-map.js";
import { configuration, origins, complete, decision, localDate, messagesFor } from "./ai.js";
import { jiraPage } from "./jira.js";
import { projectHandle, normalizePath, openFolder, searchProject } from "./project.js";
import { analysisKey, recallAnalysis, rememberAnalysis } from "./analysis-cache.js";
import { children, isReview, labels, reviewSelects, reviewLabels, reviewText } from "./review.js";
import { choiceKey } from "./choices.js";
import { collectLogCsv, logFilename } from "./log-export.js";
import { initFenceView } from "./fence-map.js";
import { uuidBySn as defaultSnTable } from "./tuya-sn.js";
import { readSnTable } from "./sn-import.js";
import {
  TUYA_ORIGINS, TUYA_HOSTS, DATA_CENTERS, LOG_TIME_RANGES,
  tuyaDataCenter, tuyaUrl, isTuyaUrl,
  normalizeActiveTab, normalizeTuyaPrefs, computeTimeRange, tuyaPage
} from "./tuya.js";

const $ = id => document.getElementById(id);
const isRegression = action => /^regression\s*test$/i.test(action?.name?.trim());
const releaseFields = ["fixVersions", "hardwareVersion", "releaseTest"];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const defaults = { jira: $("jira").value, endpoint: "", key: "", model: "" };
const storedState = await chrome.storage.local.get(["connection", "activeTab", "tuya", "snTable", "ballEnabled"]);
const sourceWindow = Number(new URLSearchParams(location.search).get("sourceWindow"));
if (sourceWindow) {
  $("collapseBall").hidden = false;
  $("collapseBall").onclick = async () => {
    const popup = await chrome.windows.getCurrent();
    await chrome.windows.update(popup.id, { state: "minimized" });
  };
}
$("ballEnabled").checked = storedState.ballEnabled !== false;
$("ballEnabled").onchange = () => chrome.storage.local.set({ ballEnabled: $("ballEnabled").checked });
let uuidBySn = defaultSnTable;
let settings = storedState.connection;
let activeTabName = normalizeActiveTab(storedState.activeTab);
let tuyaPrefs = normalizeTuyaPrefs(storedState.tuya);
let tuyaController = null;
let savedFolder = settings?.project ? await projectHandle(settings.project.id).catch(() => null) : null;
let selectedFolder = savedFolder;
let previewMessages = null;
let current, issue, advice, controller, signature, pending;
let cacheKey, draftId;
const edits = new Map();
let savedChoices = {};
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
  stopAnalysis();
  cacheKey = draftId = null;
  edits.clear();
  current = issue = advice = signature = pending = null;
  setApplying(false);
  $("active").hidden = $("result").hidden = true;
  $("empty").hidden = false;
  message("notice");
  message("feedback");
}

function selectPanel(tab) {
  for (const button of tab.parentElement.children) {
    const selected = button === tab;
    button.setAttribute("aria-selected", String(selected));
    $(button.getAttribute("aria-controls")).hidden = !selected;
  }
  document.querySelector("main").scrollTop = 0;
}

function showSettings(open, moduleName = activeTabName) {
  $("settingsView").hidden = !open;
  $("mainTabs").hidden = open;
  $("setup").setAttribute("aria-expanded", String(open));
  $("setupLabel").textContent = open ? "返回" : "设置";
  $("refresh").hidden = open || activeTabName !== "jira" || !settings;
  $("title").textContent = open ? "设置" : activeTabName === "jira" ? "Jira 择流" : "Tuya 工具";
  if (!open) {
    selectPanel($("tab-" + activeTabName));
    $("home").hidden = !settings;
    $("jiraWelcome").hidden = !!settings;
    poll();
    return;
  }
  $("jiraView").hidden = $("tuyaView").hidden = true;
  selectPanel($("settings-" + moduleName));
  $("clear").hidden = !settings;
  message("configNotice");
  for (const key of Object.keys(defaults)) $(key).value = (settings || defaults)[key];
  selectedFolder = savedFolder;
  renderFolder(settings?.project);
  message("tuyaConfigNotice");
  $("prefDeviceCenter").value = tuyaPrefs.deviceCenter;
  $("prefLogCenter").value = tuyaPrefs.logCenter;
  $("prefLogRange").value = tuyaPrefs.timeRange;
}

function setSettingsBusy(busy) {
  for (const el of $("settingsView").querySelectorAll("button, input, select")) el.disabled = busy;
  $("setup").disabled = busy;
}

function renderFolder(project) {
  $("folder").textContent = selectedFolder?.name || project?.name || "未选择项目";
  $("forget").hidden = $("projectOptions").hidden = !selectedFolder && !project;
  $("projectPath").value = project?.path || "";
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
  const keepSet = new Set([...TUYA_ORIGINS, BAIDU_ORIGIN, ...keep]);
  const unused = (granted || []).filter(origin => !keepSet.has(origin));
  if (unused.length) await chrome.permissions.remove({ origins: unused });
}

async function configure(test) {
  if (!$("settings").reportValidity()) return;
  const values = Object.fromEntries(Object.keys(defaults).map(k => [k, $(k).value]));
  try {
    const next = configuration(values);
    const sites = origins(next);
    const requested = test ? origins({ ...next, jira: next.endpoint }) : sites;
    const grant = chrome.permissions.request({ origins: requested });
    setSettingsBusy(true);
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
        next.project = { id, name: selectedFolder.name, path };
      }
      await chrome.storage.local.set({ connection: next });
      reset();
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
    setSettingsBusy(false);
  }
}

$("settings").onsubmit = event => { event.preventDefault(); configure(false); };
$("test").onclick = () => configure(true);
$("setup").onclick = () => showSettings($("settingsView").hidden);
$("connectJira").onclick = () => showSettings(true);
$("settings-jira").onclick = event => selectPanel(event.currentTarget);
$("settings-tuya").onclick = event => selectPanel(event.currentTarget);
$("clear").onclick = async () => {
  if (!confirm("清除 JIRA 和 AI 的密钥、配置、流程选项、项目引用和站点授权？TUYA 偏好会保留。")) return;
  if (settings.project) await projectHandle(settings.project.id, null);
  savedFolder = null;
  await chrome.storage.session.clear();
  const keys = Object.keys(await chrome.storage.local.get(null)).filter(key => key.startsWith("choices:"));
  await chrome.storage.local.remove(["connection", "reviewPreferences", ...keys]);
  savedChoices = {};
  await removeUnused();
  reset();
  settings = null;
  showSettings(true, "jira");
};
$("refresh").onclick = () => { reset(); poll(); };
$("openJira").onclick = () => chrome.tabs.create({ url: settings.jira, active: true, windowId: sourceWindow || undefined });

async function activeTab() {
  const scope = sourceWindow ? { windowId: sourceWindow } : { currentWindow: true };
  const [tab] = await chrome.tabs.query({ active: true, ...scope });
  return tab;
}

async function run(tab, args) {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: jiraPage, args: [{ jira: settings.jira, reviewLabels, ...args }]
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
  if (!settings || $("jiraView").hidden || polling || document.hidden) return;
  // Keep an untouched default current when the panel stays open past midnight.
  if (draftId && !$("date").closest("label").hidden && edits.get(draftId)?.date === undefined && document.activeElement !== $("date")) {
    const today = localDate();
    if ($("date").value !== today) $("date").value = today;
  }
  polling = true;
  const token = revision;
  try {
    const tab = await activeTab();
    const action = selectedAction();
    let identity;
    if (tab?.url && new URL(tab.url).origin === new URL(settings.jira).origin) {
      const probe = { mode: "probe" };
      // A user may open the dialog directly after selecting the workflow in the panel.
      if (tab.id === current?.tabId && isRegression(action) && !action.form && !applying && !controller) {
        const { id, name, fields, extra, excluded } = action;
        probe.action = { id, name, fields, extra, excluded };
        probe.issueId = issue.issueId;
      }
      identity = await run(tab, probe);
    }
    if (token !== revision) return;
    if (!identity) {
      if (current || pending) reset();
      $("waiting").textContent = "请在 " + new URL(settings.jira).host + " 打开问题详情。若已打开，请检查站点授权或刷新页面。";
      return;
    }
    const { form, ...identityFields } = identity;
    const id = JSON.stringify([tab.id, identityFields]);
    if (id === signature) {
      if (form && action === selectedAction() && !applying && !controller) {
        action.form = form;
        renderFields(action);
      }
      return;
    }
    if (pending !== id) {
      reset();
      pending = id;
      $("waiting").textContent = "正在识别 " + identity.key + "…";
      setTimeout(poll, 350);
      return;
    }
    signature = id;
    current = { tabId: tab.id, identity: identityFields };
    $("active").hidden = false;
    $("empty").hidden = true;
    $("issueKey").textContent = identity.key;
    $("summary").textContent = identity.summary;
    $("status").textContent = identity.status;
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
    const key = await analysisKey(settings, data);
    const cached = await recallAnalysis(key, data).catch(() => null);
    const saved = await chrome.storage.local.get(data.transitions.map(t => choiceKey(settings.jira, data.key, t)));
    if (token !== revision) return;
    savedChoices = saved;
    issue = data;
    advice = cached?.advice || null;
    cacheKey = key;
    $("status").textContent = issue.state;
    const label = t => t.name + (t.to ? " → " + t.to : "");
    $("action").replaceChildren(new Option("请选择流程", ""),
      ...issue.transitions.map(t => new Option(label(t), t.id)));
    $("action").value = issue.transitions.find(t => t.open)?.id || "";
    $("result").hidden = false;
    message("notice", !issue.transitions.length ? "未读取到可用流程。可尝试打开 Jira 流程菜单或表单后点击顶部刷新。" :
      cached?.changed ? "流程已变化，已有分析可供草稿复用。" : "");
    updateDraft();
  } catch (error) {
    if (token === revision) message("notice", explain(error) + " 请点击顶部刷新。", true);
  }
}

function selectedAction() {
  return issue?.transitions.find(t => t.id && t.id === $("action").value);
}

chrome.storage.local.onChanged.addListener(changes => {
  if (changes.ballEnabled) $("ballEnabled").checked = changes.ballEnabled.newValue !== false;
  if (!issue) return;
  for (const action of issue.transitions) {
    const key = choiceKey(settings.jira, issue.key, action);
    if (!changes[key]) continue;
    savedChoices[key] = changes[key].newValue;
    if (action === selectedAction() && !applying && !controller) updateDraft();
  }
});

function stopAnalysis() {
  controller?.abort();
  controller = null;
  previewMessages = null;
  $("aiTools").hidden = $("sources").hidden = $("reauthorize").hidden = true;
  $("snippets").replaceChildren();
  $("preview").textContent = "";
  $("preview").parentElement.hidden = true;
  $("preview").parentElement.open = false;
  message("aiStatus");
  setAnalysisBusy(false);
}

function setAnalysisBusy(busy) {
  for (const id of ["prepare", "analyze"]) {
    $(id).disabled = busy || applying;
    if (!busy) $(id).setAttribute("aria-busy", "false");
  }
  for (const field of $("draft").querySelectorAll("input, select, textarea, button")) field.disabled = busy || applying;
}

function showAnalysis(action) {
  $("aiTools").hidden = false;
  const content = settings.project ? "工单及匹配的源码" : "工单信息";
  $("aiHint").textContent = "点击 AI 分析将" + content + "发送至 " + new URL(settings.endpoint).host + "，补全「" + action.name + "」草稿。预览仅在本机生成。";
  $("analyze").textContent = advice?.id === action.id ? "重新 AI 分析" : "AI 分析";
  $("insight").hidden = !advice;
  if (!advice) return;
  $("suggestion").textContent = action.name;
  $("destination").textContent = action.to ? "→ " + action.to : "";
  $("analysis").textContent = advice.analysis;
  $("reason").textContent = advice.id === action.id ? advice.reason : "";
}

async function prepareMessages(signal) {
  const project = settings.project;
  let snippets = [];
  if (project) {
    $("sources").hidden = false;
    $("projectName").textContent = [project.name, project.path].filter(Boolean).join("/");
    $("reauthorize").hidden = true;
    $("snippets").replaceChildren();
    message("sourceStatus", "正在本机查找相关源码…");
    let result;
    try {
      const root = await openFolder(savedFolder, project.path);
      signal.throwIfAborted();
      result = await searchProject(root, project.path, issue, signal, files => {
        if (!signal.aborted) message("sourceStatus", "正在本机检索，已读 " + files + " 个文件…");
      });
    } catch (error) {
      signal.throwIfAborted();
      $("reauthorize").hidden = !savedFolder;
      message("sourceStatus", "项目读取失败，未发送分析请求。", true);
      throw error;
    }
    signal.throwIfAborted();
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
  }
  const messages = messagesFor(issue, snippets, draftId);
  $("preview").textContent = JSON.stringify(JSON.parse(messages[1].content), null, 2);
  $("preview").parentElement.hidden = false;
  return messages;
}

// Only the explicit analysis click can send issue data. Preview never calls the model.
async function manualAnalysis(send) {
  const action = selectedAction();
  if (!action || controller || applying) return;
  controller = new AbortController();
  const { signal } = controller;
  setAnalysisBusy(true);
  $(send ? "analyze" : "prepare").setAttribute("aria-busy", "true");
  message("aiStatus", send ? "正在准备分析…" : "正在准备预览…");
  try {
    await onIssue("probe");
    signal.throwIfAborted();
    if (!send) previewMessages = null;
    const messages = previewMessages || await prepareMessages(signal);
    signal.throwIfAborted();
    if (!send) {
      previewMessages = messages;
      $("preview").parentElement.open = true;
      message("aiStatus", "仅预览，未发送。点击 AI 分析将使用这份内容。");
      return;
    }
    await onIssue("probe");
    if (signal.aborted || selectedAction() !== action) return;
    message("aiStatus", "正在分析…");
    const raw = await complete(settings, messages, signal);
    signal.throwIfAborted();
    const result = decision(raw, issue.transitions);
    const target = result.drafts.find(d => d.id === action.id);
    if (!target) throw new Error("AI 未返回当前流程的草稿，请重试。");
    // Preserve drafts already prepared for other transitions on this issue.
    for (const old of advice?.drafts || []) {
      if (old.id === action.id) continue;
      const index = result.drafts.findIndex(d => d.id === old.id);
      if (index < 0) result.drafts.push(old);
      else if (result.drafts[index].name === old.name && result.drafts[index].to === old.to) result.drafts[index] = old;
    }
    if (!isReview(action) && advice?.review) result.review = advice.review;
    const saved = await rememberAnalysis(cacheKey, issue, result).then(() => true, () => false);
    signal.throwIfAborted();
    advice = result;
    previewMessages = null;
    $("preview").parentElement.open = false;
    updateDraft();
    message("aiStatus", "分析完成，已更新「" + action.name + "」草稿。核对后点击下方按钮填写 Jira。" + (saved ? "" : "结果未能缓存。"));
  } catch (error) {
    if (!signal.aborted) message("aiStatus", explain(error), true);
  } finally {
    if (!signal.aborted) {
      controller = null;
      setAnalysisBusy(false);
    }
  }
}

// Use Jira's field choices when available, retaining text entry for older servers.
function draftField(id, choices, value, emptyHint) {
  const options = [...new Set((choices || []).filter(v => typeof v === "string" && v.trim()))];
  const field = document.createElement(options.length || emptyHint ? "select" : "input");
  field.id = id;
  if (options.length || emptyHint) {
    field.add(new Option(emptyHint || "保持原值", ""));
    for (const option of options) field.add(new Option(option, option));
    field.value = options.find(option => option.trim().toLowerCase() === value?.trim().toLowerCase()) || "";
  } else {
    field.placeholder = "保持原值";
    field.value = value || "";
  }
  $(id).replaceWith(field);
}

function renderFields(action) {
  const saved = savedChoices[choiceKey(settings.jira, issue.key, action)] || {};
  const draft = advice?.drafts.find(d => d.id === action.id && d.name === action.name && d.to === action.to);
  const edited = edits.get(action.id) || {};
  const manual = edited.choices || {};
  const { options = {}, current = {}, extra = {}, release = {} } = action.form || {};
  const available = { ...action.options, ...options };
  const regression = isRegression(action);
  const show = name => {
    if (name === "date" && action.form) return action.form.hasDate;
    if (regression && action.form) return !!options[name] || name in release;
    return (!isReview(action) && !regression) || action.fields?.[name] || available[name];
  };
  // Earlier versions stored required Regression Test fields under their Jira IDs.
  const previous = name => {
    if (!regression || saved[name] != null) return saved[name];
    const id = action.fields?.[name];
    if (id) return saved[id];
    if (name === "subCategory" && action.fields?.category) return saved[action.fields.category + ":1"];
  };
  const value = name => manual[name] ?? previous(name) ?? current[name] ?? "";
  function draw(id, name, items, wanted) {
    const list = labels(items);
    let emptyHint;
    if (regression && !list.length && !wanted && (id.startsWith("regression-") || id === "parent" || id === "child")) {
      const parent = name === "child" ? $("parent") : name === "subCategory" ? $("regression-category") : null;
      emptyHint = parent && !parent.value ? "请先选择上级" : action.form ? "请在 Jira 中选择" : "打开 Jira 表单后读取";
    }
    draftField(id, list, wanted, emptyHint);
    $(id).dataset.choice = name;
  }
  function cascade(parentId, parent, childId, child) {
    draw(parentId, parent, available[parent], value(parent));
    const update = changed => {
      const selected = $(parentId).value;
      const nested = children(action.options[parent], selected);
      const sameParent = selected === (current[parent] || "");
      const items = nested.length ? nested : (sameParent ? available[child] : action.options[child]);
      const wanted = changed || (!selected && value(parent)) ? "" : manual[child] ??
        (selected === (previous(parent) || "") ? previous(child) : undefined) ??
        (sameParent ? current[child] : "");
      draw(childId, child, items, wanted);
    };
    update(false);
    $(parentId).dataset.child = child;
    $(parentId).onchange = () => update(true);
  }
  for (const name of ["priority", "report", "date"]) $(name).closest("label").hidden = !show(name);
  for (const name of ["priority", "report"]) {
    const items = available[name]?.length ? available[name] : name === "report" ? ["是", "否"] : [];
    let wanted = manual[name] ?? saved[name] ?? (draft?.[name] || current[name]);
    if (name === "report") {
      const yes = /^(是|yes|是\s*yes|yes\s*是)$/i, no = /^(否|no|否\s*no|no\s*否)$/i;
      const pattern = yes.test(wanted) ? yes : no.test(wanted) ? no : null;
      if (pattern) wanted = labels(items).find(item => pattern.test(item)) || wanted;
    }
    draw(name, name, items, show(name) ? wanted : "");
  }
  $("date").value = show("date") ? edited.date ?? localDate() : "";
  $("comment").value = edited.comment ?? draft?.comment ?? advice?.commonComment ?? "";
  $("features").hidden = regression ? !show("feature") && !show("child") :
    !available.feature && !available.child && !action.fields?.feature && !action.fields?.child;
  cascade("parent", "feature", "child", "child");
  $("regression-department").closest("label").hidden = !regression || !show("department");
  $("regression").hidden = !regression;
  if (regression) {
    for (const name of releaseFields) {
      $(name).closest("label").hidden = !show(name);
      $(name).value = edited[name] ?? release[name] ?? "";
    }
    const versions = options.fixVersions?.length ? options.fixVersions : action.options.fixVersions;
    $("versionOptions").replaceChildren(...labels(versions).map(v => new Option(v, v)));
    for (const name of ["department", "closeType"]) {
      const id = "regression-" + name;
      draw(id, name, available[name], value(name));
    }
    $("regression-closeType").closest("label").hidden = !show("closeType");
    $("regression-category").closest(".grid").hidden = !show("category");
    cascade("regression-category", "category", "regression-subCategory", "subCategory");
  }

  function row(container, id, label, tag = "input") {
    const row = document.createElement("label");
    row.textContent = label;
    const field = document.createElement(tag);
    field.id = id;
    row.append(field);
    container.append(row);
    return field;
  }
  $("extraChoices").replaceChildren();
  action.extra = { ...action.extra, ...extra };
  for (const [name, label] of Object.entries(action.extra)) {
    if (regression && action.form && !options[name]) continue;
    if (name.endsWith(":1") || (!available[name] && !saved[name])) continue;
    row($("extraChoices"), name, label);
    const child = name + ":1";
    if (available[child] || saved[child] || action.options[name]?.some(Array.isArray)) {
      action.extra[child] ||= label + "（二级）";
      row($("extraChoices"), child, action.extra[child]);
      cascade(name, name, child, child);
    } else draw(name, name, available[name], value(name));
  }
  $("review").hidden = !isReview(action);
  $("reviewFields").replaceChildren();
  if (!isReview(action)) return;
  const text = { scope: "无", ...(advice ? reviewText(issue, advice) : {}), ...edited.review };
  const grid = document.createElement("div");
  grid.className = "grid";
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "查看和修改评审文本";
  details.append(summary);
  $("reviewFields").append(grid, details);
  for (const [name, label] of Object.entries(reviewLabels)) {
    const id = "review-" + name;
    if (reviewSelects.includes(name)) {
      if (name === "subCategory" || (!show(name) && !saved[name])) continue;
      row(grid, id, label);
      if (name === "category") {
        row(grid, "review-subCategory", reviewLabels.subCategory);
        cascade(id, name, "review-subCategory", "subCategory");
      } else draw(id, name, available[name], value(name));
    } else {
      const field = row(details, id, label, "textarea");
      field.rows = name === "scope" ? 1 : 3;
      field.value = text[name] || "";
    }
  }
}

function updateDraft() {
  message("feedback");
  const action = selectedAction();
  draftId = action?.id;
  $("apply").disabled = $("draft").hidden = !action;
  if (!action) return;
  showAnalysis(action);
  renderFields(action);
  $("apply").textContent = action.screen ? "按草稿选择流程并填写 Jira" : "填写已打开的 Jira 表单";
  if (!action.screen) message("feedback", "无法确认此流程有表单。请先核实并打开「" + action.name + "」，再点击填写。无表单的流程可能立即提交。", true);
}

function setApplying(busy) {
  applying = $("action").disabled = busy;
  $("apply").setAttribute("aria-busy", String(busy));
  setAnalysisBusy(false);
}

function draftValues() {
  const regression = $("regression").hidden ? null : {};
  if (regression) {
    for (const field of $("draft").querySelectorAll('[id^="regression-"], #regression input, #regression textarea')) {
      if (!field.closest("[hidden]")) regression[field.dataset.choice || field.id] = field.value.trim();
    }
  }
  const review = $("review").hidden ? null : Object.fromEntries(
    Object.keys(reviewLabels).map(name => [name, $("review-" + name)?.value.trim() || ""])
  );
  return {
    regression, review, extra: Object.fromEntries([...$("extraChoices").querySelectorAll("[data-choice]")].map(el => [el.id, el.value.trim()])),
    priority: $("priority").value.trim(), report: $("report").value, date: $("date").value,
    comment: $("comment").value.trim(), feature: $("features").hidden ? [] : [$("parent").value.trim(), $("child").value.trim()]
  };
}

async function apply() {
  const action = issue.transitions.find(t => t.id === $("action").value);
  if (!action || applying || controller || !$("date").reportValidity()) return;
  const token = revision;
  setApplying(true);
  const values = draftValues();
  const buttonText = $("apply").textContent;
  $("apply").textContent = "正在填写…";
  const params = { action, values, issueId: issue.issueId };
  message("feedback", "正在查找「" + action.name + "」表单…");
  $("feedback").scrollIntoView({ block: "nearest" });
  try {
    let response = await onIssue("open", params);
    for (let i = 0; (response.waiting || response.form) && i < 16; i++) {
      if (token !== revision) return;
      if (response.form) {
        action.form = response.form;
        renderFields(action);
        setApplying(true);
        Object.assign(values, draftValues());
        params.inspected = true;
        response = await onIssue("fill", params);
        continue;
      }
      await pause(400);
      if (token !== revision) return;
      response = await onIssue(response.menu ? "menu" : "fill", { ...params, finalAttempt: i === 15 });
    }
    if (token !== revision) return;
    if (response.waiting || response.form) throw new Error("未检测到对应表单，请手动打开后再点预填。");
    const { filled, skipped, verify = [] } = response;
    if (response.updatedForm) {
      action.form = response.updatedForm;
      renderFields(action);
    }
    const summary = filled.length ? "已填入或匹配 " + filled.join("、") + "。" : "未改动字段。";
    const check = [...skipped, ...verify];
    message("feedback", "已选中「" + action.name + "」。" + summary + (check.length ? "请手动检查 " + check.join("、") + "。" : "") + "尚未提交。", !!check.length);
  } catch (error) {
    if (token === revision) message("feedback", explain(error), true);
  } finally {
    if (token === revision) {
      setApplying(false);
      $("apply").textContent = buttonText;
      $("feedback").scrollIntoView({ block: "nearest" });
    }
  }
}

$("prepare").onclick = () => manualAnalysis(false);
$("analyze").onclick = () => manualAnalysis(true);
$("draft").oninput = $("draft").onchange = ({ target }) => {
  if (!draftId || !target.id) return;
  const edited = edits.get(draftId) || {};
  if (target.dataset.choice) {
    edited.choices ||= {};
    edited.choices[target.dataset.choice] = target.value;
    if (target.dataset.child) edited.choices[target.dataset.child] = "";
  } else if (target.id.startsWith("review-")) {
    const name = target.id.slice(7);
    edited.review ||= {};
    edited.review[name] = target.value;
  } else {
    edited[target.id] = target.value;
  }
  edits.set(draftId, edited);
};
$("action").onchange = () => {
  stopAnalysis();
  updateDraft();
};
$("apply").onclick = apply;

function selectTab(tabName, persist = true) {
  activeTabName = normalizeActiveTab(tabName);
  showSettings(false);
  if (persist) chrome.storage.local.set({ activeTab: activeTabName }).catch(() => {});
}

function saveTuyaPrefs(patch) {
  tuyaPrefs = normalizeTuyaPrefs({ ...tuyaPrefs, ...patch });
  return chrome.storage.local.set({ tuya: tuyaPrefs });
}

function renderTuyaTimeRanges() {
  $("tuyaTimeRanges").replaceChildren(...LOG_TIME_RANGES.map(item => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset" + (item.id === tuyaPrefs.timeRange ? " active" : "");
    btn.dataset.range = item.id;
    btn.textContent = item.label;
    btn.setAttribute("aria-pressed", String(item.id === tuyaPrefs.timeRange));
    btn.onclick = () => {
      saveTuyaPrefs({ timeRange: item.id }).catch(() => {});
      message("tuyaLogStatus");
      renderTuyaTimeRanges();
    };
    return btn;
  }));
}

function renderTuyaPrefs() {
  $("tuyaDataCenter").value = tuyaPrefs.deviceCenter;
  $("tuyaLogDataCenter").value = tuyaPrefs.logCenter;
  renderTuyaTimeRanges();
}

const updateDeviceFences = initFenceView();

function renderTuyaBinding(binding) {
  updateDeviceFences(binding);
  $("tuyaBinding").hidden = !binding;
  $("tuyaBoundId").textContent = binding?.deviceId || "";
  $("tuyaBoundUser").textContent = binding ? binding.user || "未读取到" : "";
  $("tuyaBoundApp").textContent = binding ? binding.app || "未读取到" : "";

  // Clear only IDs supplied by the last lookup, leaving manual edits intact.
  const source = $("tuyaLogSource");
  if (binding || !source.hidden) {
    $("tuyaDeviceId").value = binding?.deviceId || "";
    source.hidden = !binding;
    source.textContent = binding ? "已从「" + tuyaDataCenter(tuyaPrefs.deviceCenter).label + "」的设备查找结果填入，请核对日志数据中心。" : "";
    message("tuyaLogStatus");
  }
}

function initSnPicker(input, onChange) {
  const list = $("tuyaSnOptions");
  let active;
  function highlight(option) {
    active?.setAttribute("aria-selected", "false");
    active = option;
    if (active) {
      active.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }
  function close() {
    highlight(null);
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
  }
  function choose(sn) {
    input.value = sn;
    onChange(sn);
    close();
  }
  function show(filter = "") {
    const matches = [...uuidBySn.keys()].filter(sn => sn.includes(filter));
    if (!matches.length) return close();
    list.replaceChildren(...matches.map((sn, index) => {
      const option = document.createElement("div");
      option.id = "snOption" + index;
      option.setAttribute("role", "option");
      option.textContent = sn;
      option.onclick = () => choose(sn);
      return option;
    }));
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    list.scrollTop = 0;
    highlight(list.children[matches.indexOf(input.value.trim().toUpperCase())]);
  }
  // Keep focus on the editable input while selecting from the list.
  list.onmousedown = event => event.preventDefault();
  input.onblur = close;
  input.onclick = () => show();
  input.oninput = () => {
    const sn = input.value.trim().toUpperCase();
    onChange(sn);
    show(sn);
  };
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) show();
      const down = event.key === "ArrowDown";
      highlight(down ? active?.nextElementSibling || list.firstElementChild
                     : active?.previousElementSibling || list.lastElementChild);
    } else if (event.key === "Enter" && active) {
      event.preventDefault();
      choose(active.textContent);
    } else if (event.key === "Escape") close();
  };
}

function initSnSettings(refreshSelection) {
  const fileInput = $("snTableFile");
  function applyTable(rows) {
    uuidBySn = rows ? new Map(rows) : defaultSnTable;
    $("snTableInfo").textContent = (rows ? "本地表" : "内置表") + " · " + uuidBySn.size + " 条";
    $("resetSnTable").hidden = !rows;
    refreshSelection();
  }
  applyTable(storedState.snTable);
  chrome.storage.local.onChanged.addListener(changes => {
    if (changes.snTable) applyTable(changes.snTable.newValue);
  });
  async function update(file) {
    setSettingsBusy(true);
    message("snTableNotice");
    try {
      const rows = file ? await readSnTable(file) : null;
      const action = rows ? "导入 " + rows.length + " 条对应关系" : "恢复内置表";
      if (!confirm(action + "，替换当前的 " + uuidBySn.size + " 条记录？")) return;
      if (rows) await chrome.storage.local.set({ snTable: rows });
      else await chrome.storage.local.remove(["snTable"]);
      applyTable(rows);
      message("snTableNotice", "对应表已更新。");
    } catch (error) {
      message("snTableNotice", "更新失败，已保留原表。" + explain(error), true);
    } finally {
      setSettingsBusy(false);
    }
  }
  $("updateSnTable").onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (file) update(file);
  };
  $("resetSnTable").onclick = () => update(null);
}

function initTuyaPanel() {
  const queryInput = $("tuyaUuid");
  const snInput = $("tuyaSn");
  function fillUuid(sn) {
    queryInput.value = uuidBySn.get(sn) || "";
    renderTuyaBinding(null);
    message("tuyaDeviceStatus", sn && !queryInput.value ? "未匹配到 SN 码，请核对或直接输入生产 UUID。" : "");
  }
  initSnPicker(snInput, fillUuid);
  initSnSettings(() => {
    if (snInput.value) fillUuid(snInput.value.trim().toUpperCase());
  });
  const uuidPlaceholder = queryInput.placeholder;
  $("tuyaSearchType").onchange = event => {
    const byId = event.target.value === "deviceId";
    $("tuyaSnField").hidden = byId;
    snInput.value = "";
    queryInput.value = "";
    queryInput.placeholder = byId ? "输入设备 ID" : uuidPlaceholder;
    $("tuyaQueryLabel").textContent = byId ? "设备 ID" : "生产UUID";
    renderTuyaBinding(null);
    message("tuyaDeviceStatus");
    queryInput.focus();
  };
  $("tuyaLogDownload").onclick = () => runTuyaAction("log", true);
  $("tuyaLogCancel").onclick = () => {
    tuyaController?.abort();
    $("tuyaLogCancel").disabled = true;
    message("tuyaLogStatus", "正在取消下载…");
  };
  for (const id of ["tuyaDataCenter", "tuyaLogDataCenter", "prefDeviceCenter", "prefLogCenter"]) {
    $(id).replaceChildren(...DATA_CENTERS.map(dc => new Option(dc.label, dc.id)));
  }
  $("prefLogRange").replaceChildren(...LOG_TIME_RANGES.map(range => new Option(range.label, range.id)));
  $("tuyaSettings").onsubmit = async event => {
    event.preventDefault();
    setSettingsBusy(true);
    const previous = tuyaPrefs;
    try {
      await saveTuyaPrefs({
        deviceCenter: $("prefDeviceCenter").value,
        logCenter: $("prefLogCenter").value,
        timeRange: $("prefLogRange").value
      });
    } catch (error) {
      tuyaPrefs = previous;
      message("tuyaConfigNotice", explain(error), true);
      return;
    } finally {
      setSettingsBusy(false);
    }
    if (previous.deviceCenter !== tuyaPrefs.deviceCenter) renderTuyaBinding(null);
    renderTuyaPrefs();
    if (!tuyaController) {
      message("tuyaDeviceStatus");
      message("tuyaLogStatus");
    }
    showSettings(false);
  };
  for (const page of ["device", "log"]) {
    $("tuya-" + page).onclick = event => {
      selectPanel(event.currentTarget);
      saveTuyaPrefs({ page }).catch(() => {});
    };
    const device = page === "device";
    const status = device ? "tuyaDeviceStatus" : "tuyaLogStatus";
    const input = $(device ? "tuyaUuid" : "tuyaDeviceId");
    const button = $(device ? "tuyaDeviceSearch" : "tuyaLogSearch");
    $(device ? "tuyaDataCenter" : "tuyaLogDataCenter").onchange = event => {
      const center = event.target.value;
      // Logs follow the device lookup, but choosing a log center never changes the lookup.
      saveTuyaPrefs(device ? { deviceCenter: center, logCenter: center } : { logCenter: center }).catch(() => {});
      if (device) {
        $("tuyaLogDataCenter").value = center;
        renderTuyaBinding(null);
        message("tuyaLogStatus");
      }
      message(status);
    };
    button.onclick = () => runTuyaAction(page);
    input.oninput = () => {
      if (device) {
        snInput.value = "";
        renderTuyaBinding(null);
      } else $("tuyaLogSource").hidden = true;
      message(status);
    };
    input.onkeydown = event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        button.click();
      }
    };
  }
  selectPanel($("tuya-" + tuyaPrefs.page));
  renderTuyaPrefs();
}

function setTuyaBusy(buttonId = "", busyText = "") {
  const busy = !!busyText;
  for (const el of $("tuyaView").querySelectorAll("section button, input, select")) el.disabled = busy;
  const downloading = busy && buttonId === "tuyaLogDownload";
  $("tuyaLogDownload").hidden = downloading;
  $("tuyaLogCancel").hidden = !downloading;
  $("tuyaLogCancel").disabled = false;
  for (const id of ["tuyaDeviceSearch", "tuyaLogSearch"]) $(id).setAttribute("aria-busy", String(busy && buttonId === id));
  $("tuyaDeviceSearch").textContent = buttonId === "tuyaDeviceSearch" && busy ? busyText : "打开并搜索设备";
  $("tuyaLogSearch").textContent = buttonId === "tuyaLogSearch" && busy ? busyText : "打开并查看 Log";
}

async function ensureTuyaPermission(dc) {
  const origin = dc.origin + "/*";
  if (chrome.permissions?.contains) {
    const granted = await chrome.permissions.contains({ origins: [origin] });
    if (granted) return true;
  }
  return !!(await chrome.permissions.request({ origins: [origin] }));
}

async function waitForTabReady(tabId, signal, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      throw new Error("目标标签页已关闭。");
    }
    if (!tab) throw new Error("目标标签页已关闭。");
    if (tab.status === "complete" && tab.url !== "about:blank") return tab;
    await pause(250);
  }
  return await chrome.tabs.get(tabId).catch(() => null);
}

async function runTuyaPhase(tabId, args, signal, maxAttempts = 32) {
  let waitForSwitch = false;
  const reading = args.mode === "readLogPage";
  let advance = reading && args.after > 0;
  for (let i = 0; i < maxAttempts; i++) {
    signal.throwIfAborted();
    let res;
    try {
      // Click next only once. Poll without clicking while the old rows remain visible.
      const pageFlags = reading ? { advance, allowEmpty: !advance && i >= 3 } : {};
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId }, world: "MAIN", func: tuyaPage,
        args: [{ allowedHosts: TUYA_HOSTS, allDataCenters: DATA_CENTERS, waitForSwitch, ...args, ...pageFlags }]
      });
      res = injection?.result;
    } catch (error) {
      let tab;
      try {
        tab = await chrome.tabs.get(tabId);
      } catch {
        throw new Error("目标标签页已关闭。");
      }
      if (i >= 2 && tab?.status === "complete" && tab.url !== "about:blank" && !isTuyaUrl(tab.url)) {
        return { loginRequired: true };
      }
      if (reading) throw new Error("无法继续读取日志，请检查登录状态和日志标签页。");
      if (i >= maxAttempts - 1) throw error;
      await pause(400);
      continue;
    }
    // A cross-region navigation can destroy the injected script before it returns.
    if (res && !res.waiting) return res;
    if (res?.advanced) advance = false;
    if (res?.switched) waitForSwitch = true;
    if (i === maxAttempts - 1 && res?.reason) return { ...res, error: res.reason };
    await pause(500);
  }
  return { timeout: true };
}

async function downloadLogs(tabId, dc, deviceId, range, signal) {
  message("tuyaLogStatus", "正在读取日志，请勿在涂鸦页面切换筛选条件或翻页。");
  const { count, pages, file } = await collectLogCsv({
    dc, deviceId, range, signal,
    readPage: after => runTuyaPhase(tabId, {
      mode: "readLogPage", dataCenter: dc, deviceId, timeRange: range, after
    }, signal, 60),
    progress: (pages, count) => message("tuyaLogStatus", "已读取 " + pages + " 页，已合并 " + count + " 条日志…")
  });
  signal.throwIfAborted();
  if (!file) {
    message("tuyaLogStatus", "所选时间段内没有可下载的日志。", true);
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = logFilename(dc, deviceId, range);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  message("tuyaLogStatus", "已合并 " + pages + " 页、" + count + " 条日志，已发起下载。\n" + link.download);
}

async function runTuyaAction(kind, download = false) {
  const isDevice = kind === "device";
  const statusId = isDevice ? "tuyaDeviceStatus" : "tuyaLogStatus";
  const buttonId = isDevice ? "tuyaDeviceSearch" : download ? "tuyaLogDownload" : "tuyaLogSearch";
  const searchType = $("tuyaSearchType").value;
  const fieldName = searchType === "deviceId" ? "设备 ID" : "生产UUID";
  const query = isDevice ? $("tuyaUuid").value.trim() : "";
  if (isDevice) renderTuyaBinding(null);
  if (isDevice && !query) {
    message(statusId, "请输入" + fieldName + "。", true);
    $("tuyaUuid").focus();
    return;
  }
  const deviceId = isDevice ? "" : $("tuyaDeviceId").value.trim();
  if (download && !deviceId) {
    message(statusId, "下载日志前请填写设备 ID。", true);
    $("tuyaDeviceId").focus();
    return;
  }
  const dc = tuyaDataCenter(tuyaPrefs[kind + "Center"]);
  const targetUrl = tuyaUrl(dc.id, kind);
  const range = isDevice ? null : computeTimeRange(tuyaPrefs.timeRange);

  tuyaController?.abort();
  const currentController = new AbortController();
  tuyaController = currentController;
  const { signal } = currentController;
  setTuyaBusy(buttonId, isDevice ? "正在打开并搜索…" : "正在打开日志…");
  message(statusId, "正在新标签页打开「" + dc.label + "」" + (isDevice ? "设备管理…" : "设备日志…"));

  try {
    if (!await ensureTuyaPermission(dc)) {
      throw new Error("未获得 " + new URL(dc.origin).host + " 站点访问权限。");
    }
    signal.throwIfAborted();
    const tab = await chrome.tabs.create({ url: targetUrl, active: true, windowId: sourceWindow || undefined });
    await waitForTabReady(tab.id, signal);
    signal.throwIfAborted();

    if (isDevice) {
      message(statusId, "正在「" + dc.label + "」按" + fieldName + "搜索并读取绑定信息…");
      const res = await runTuyaPhase(tab.id, { mode: "searchDevice", dataCenter: dc, [searchType]: query }, signal);
      signal.throwIfAborted();
      if (dc.id !== tuyaPrefs.deviceCenter) {
        message(statusId, "数据中心已改变，请重新查找设备。", true);
        return;
      }
      if (res?.loginRequired) {
        message(statusId, "请先在打开的页面登录涂鸦开发者平台，登录后重新点击。", true);
        return;
      }
      if (res?.error) {
        message(statusId, res.error, true);
        return;
      }
      if (res?.timeout) {
        message(statusId, "已打开「" + dc.label + "」设备管理页，但未识别到搜索框，请在页面手动搜索。", true);
        return;
      }
      if (!res?.searched) {
        message(statusId, res?.reason || "已填写" + fieldName + "，请在页面点击搜索。", true);
        return;
      }
      if (!res.verified) {
        message(statusId, "已点击搜索，未识别到设备列表，请在页面核对结果。", true);
        return;
      }
      if (res.empty) {
        message(statusId, "「" + dc.label + "」未查到该" + fieldName + "对应的设备。");
        return;
      }
      const summary = "已打开「" + dc.label + "」，已按" + fieldName + "「" + query + "」搜索。";
      if (!res.binding) {
        const reason = res.unbound ? "当前列表中没有已绑定设备。" : res.bindingError || "无法识别设备绑定状态，请在列表中核对。";
        message(statusId, summary + reason, !res.unbound);
        return;
      }
      renderTuyaBinding(res.binding);
      const partial = !res.binding.user || !res.binding.app;
      const multiple = res.binding.multiple ? "找到多台已绑定设备，已选取第一台。" : "";
      message(statusId, summary + multiple + "设备 ID 已填入 Log 查看。" + (partial ? "未读全绑定信息，请在设备详情中核对。" : ""), partial);
      return;
    }

    message(statusId, "正在选择「" + range.label + "」并搜索…");
    const timePayload = {
      id: range.id, label: range.label, aliases: range.aliases,
      startText: range.startText, endText: range.endText,
      startHM: range.startHM, endHM: range.endHM,
      startDate: range.startDate, endDate: range.endDate
    };
    const res = await runTuyaPhase(tab.id, {
      mode: "searchLog", dataCenter: dc, deviceId, timeRange: timePayload, verifyLogDevice: !download
    }, signal);
    signal.throwIfAborted();
    if (res?.loginRequired) {
      message(statusId, "请先在打开的页面登录涂鸦开发者平台，登录后重新点击。", true);
      return;
    }
    if (!download && deviceId && (res?.deviceMissing || res?.deviceIdApplied === false || res?.timeout ||
        (res?.timeApplied && !res.searched))) {
      const current = await chrome.tabs.get(tab.id);
      signal.throwIfAborted();
      const url = new URL(targetUrl);
      const page = new URL(current.url || "about:blank");
      if (page.origin !== url.origin || page.pathname.replace(/\/$/, "") !== url.pathname) {
        message(statusId, "日志页面已切换，已停止自动跳转。", true);
        return;
      }
      url.searchParams.set("deviceId", deviceId);
      await chrome.tabs.update(tab.id, { url: url.href });
      message(statusId, "未能通过页面搜索设备，已改用设备 ID 直达「" + dc.label + "」日志页，请核对时间段。");
      return;
    }
    if (res?.error) {
      message(statusId, res.error, true);
      return;
    }
    if (res?.timeout) {
      message(statusId, "已打开「" + dc.label + "」设备日志页，但未识别到筛选控件，请在页面手动搜索。", true);
      return;
    }
    if (deviceId && !res?.deviceIdApplied) {
      message(statusId, res?.reason || "未能确认设备 ID，已停止自动搜索，请在日志页核对并查询。", true);
      return;
    }
    if (!res?.timeApplied) {
      const suffix = res?.searched ? "已点击搜索，但未自动设置时间段，请在页面核对时间。" : (res?.reason || "未能自动设置时间段，请在页面手动选择时间后搜索。");
      message(statusId, "已打开「" + dc.label + "」，" + suffix, true);
      return;
    }
    if (!res?.searched) {
      message(statusId, "已打开「" + dc.label + "」并选择「" + range.label + "」，" + (res?.reason || "请手动点击搜索。"), true);
      return;
    }
    if (download) {
      await downloadLogs(tab.id, dc, deviceId, timePayload, signal);
      return;
    }
    message(statusId, "已打开「" + dc.label + "」，" + (deviceId ? "已填入设备 ID，" : "") + "已按「" + range.label + "」搜索日志。");
  } catch (error) {
    if (!signal.aborted) message(statusId, explain(error), true);
  } finally {
    if (tuyaController === currentController) {
      if (download && signal.aborted) message(statusId, "已取消下载，未生成文件。");
      tuyaController = null;
      setTuyaBusy(buttonId);
    }
  }
}

$("tab-jira").onclick = () => selectTab("jira");
$("tab-tuya").onclick = () => selectTab("tuya");

initTuyaPanel();
chrome.tabs.onActivated.addListener(poll);
document.addEventListener("visibilitychange", poll);
setInterval(poll, 1500);
function openShortcut(target) {
  if (!["jira", "tuya", "device", "log"].includes(target)) return;
  selectTab(target === "jira" ? "jira" : "tuya");
  if (target === "device" || target === "log") $("tuya-" + target).click();
}

const initialTarget = sourceWindow && new URLSearchParams(location.search).get("target");
if (initialTarget) openShortcut(initialTarget);
else selectTab(activeTabName, false);
if (sourceWindow) {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type !== "ball-navigate" || message.windowId !== sourceWindow) return;
    openShortcut(message.target);
    respond(true);
  });
}
