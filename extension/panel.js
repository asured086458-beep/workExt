import { configuration, origins, complete, decision, dueDate, messagesFor } from "./ai.js";
import { jiraPage } from "./jira.js";
import { projectHandle, normalizePath, openFolder, searchProject } from "./project.js";
import { analysisKey, recallAnalysis, rememberAnalysis } from "./analysis-cache.js";
import { children, featureDefault, isReview, labels, reviewChoice, reviewDefaults, reviewLabels, reviewText } from "./review.js";

const $ = id => document.getElementById(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const defaults = { jira: $("jira").value, endpoint: "", key: "", model: "" };
let settings = (await chrome.storage.local.get("connection")).connection;
let savedFolder = settings?.project ? await projectHandle(settings.project.id).catch(() => null) : null;
let selectedFolder = savedFolder;
let previewMessages = null;
let current, issue, advice, controller, signature, pending;
let cacheKey, draftId;
const edits = new Map();
const reviewPreferences = (await chrome.storage.local.get("reviewPreferences")).reviewPreferences || {};
const reviewKey = () => JSON.stringify([settings.jira, issue.key.split("-")[0]]);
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

function showSettings(open) {
  reset();
  $("settings").hidden = !open;
  $("home").hidden = open;
  $("setup").disabled = $("refresh").disabled = open;
  $("cancel").hidden = $("clear").hidden = !settings;
  message("configNotice");
  for (const key of Object.keys(defaults)) {
    const value = (settings || defaults)[key];
    $(key).value = value;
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
  const unused = (granted || []).filter(origin => !keep.includes(origin));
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
        next.project = { id, name: selectedFolder.name, path };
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
  await chrome.storage.session.clear();
  await chrome.storage.local.remove(["connection", "reviewPreferences"]);
  for (const key of Object.keys(reviewPreferences)) delete reviewPreferences[key];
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
    if (token !== revision) return;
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
  $("prepare").disabled = $("analyze").disabled = busy || applying;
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
function draftField(id, choices, value) {
  const options = [...new Set((choices || []).filter(v => typeof v === "string" && v.trim()))];
  const field = document.createElement(options.length ? "select" : "input");
  field.id = id;
  if (options.length) {
    field.add(new Option("保持原值", ""));
    for (const option of options) field.add(new Option(option, option));
    field.value = options.find(option => option.trim().toLowerCase() === value?.trim().toLowerCase()) || "";
  } else {
    field.placeholder = "保持原值";
    field.value = value || "";
  }
  $(id).replaceWith(field);
}

function renderReview(action, previous = {}, form = action.form) {
  $("review").hidden = !isReview(action);
  $("reviewFields").replaceChildren();
  if (!isReview(action)) return;
  const saved = reviewPreferences[reviewKey()] || {};
  const choices = { ...action.reviewOptions, ...form?.options };
  const text = { ...(advice ? reviewText(issue, advice) : { scope: "无" }), ...previous.review };
  const manual = new Set(previous.manual || []);
  const grid = document.createElement("div");
  grid.className = "grid";
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "查看和修改评审文本";
  details.append(summary);
  $("reviewFields").append(grid, details);
  function drawChoice(name) {
    const id = "review-" + name;
    const parent = $("review-category")?.value;
    const nested = children(action.reviewOptions?.category, parent);
    const items = name === "subCategory" && nested.length ? nested : choices[name];
    const wanted = manual.has(name) ? text[name] :
      form?.current[name] || saved[name] || reviewDefaults[name];
    draftField(id, labels(items), reviewChoice(name, items, wanted));
    $(id).dataset.manual = String(manual.has(name));
    $(id).onchange = () => {
      $(id).dataset.manual = "true";
      if (name === "category") {
        manual.delete("subCategory");
        drawChoice("subCategory");
      }
    };
  }
  for (const [name, label] of Object.entries(reviewLabels)) {
    const row = document.createElement("label");
    row.textContent = label;
    const select = name in reviewDefaults;
    const field = document.createElement(select ? "input" : "textarea");
    field.id = "review-" + name;
    row.append(field);
    (select ? grid : details).append(row);
    if (select) drawChoice(name);
    else {
      field.rows = name === "scope" ? 1 : 3;
      field.value = text[name] || "";
    }
  }
}

async function rememberChoices(values, filled) {
  if (!values.manual?.length) return;
  const key = reviewKey();
  const saved = reviewPreferences[key] ||= {};
  for (const name of values.manual) {
    if (filled.includes(reviewLabels[name])) saved[name] = values.review[name];
  }
  await chrome.storage.local.set({ reviewPreferences });
}

function updateDraft() {
  message("feedback");
  const action = selectedAction();
  draftId = action?.id;
  $("apply").disabled = $("draft").hidden = !action;
  if (!action) return;
  showAnalysis(action);
  const draft = advice?.drafts.find(d => d.id === action.id && d.name === action.name && d.to === action.to);
  const edited = edits.get(action.id);
  const selected = { comment: advice?.commonComment, ...draft, ...edited };
  renderReview(action, edited);
  const show = name => !isReview(action) || action.fields?.[name] || action.options[name];
  for (const name of ["priority", "report", "date"]) $(name).closest("label").hidden = !show(name);
  draftField("priority", action.options.priority, show("priority") ? selected.priority : "");
  $("report").value = show("report") ? selected.report || "" : "";
  $("date").value = show("date") ? selected.date ?? dueDate(selected.days ?? null) : "";
  $("comment").value = selected.comment || "";
  const features = action.options.feature || [];
  $("features").hidden = !features.length && !action.fields?.feature && !action.fields?.child && !isReview(action);
  const [parent, child] = edited?.feature || featureDefault;
  draftField("parent", labels(features), parent);
  const updateChild = value => {
    const options = children(features, $("parent").value);
    draftField("child", labels(options.length ? options : action.options.child), value);
  };
  const isIot = () => $("parent").value.trim().toUpperCase() === featureDefault[0];
  updateChild(edited?.feature ? child : isIot() ? featureDefault[1] : "");
  $("parent").onchange = () => updateChild(isIot() ? featureDefault[1] : "");
  $("apply").textContent = action.screen ? "按草稿选择流程并填写 Jira" : "填写已打开的 Jira 表单";
  if (!action.screen) message("feedback", "无法确认此流程有表单。请先核实并打开「" + action.name + "」，再点击填写。无表单的流程可能立即提交。", true);
}

function setApplying(busy) {
  applying = $("action").disabled = busy;
  setAnalysisBusy(false);
}

function draftValues() {
  const review = $("review").hidden ? null : Object.fromEntries(
    Object.keys(reviewLabels).map(name => [name, $("review-" + name).value.trim()])
  );
  return {
    review, manual: review ? Object.keys(reviewDefaults).filter(name => $("review-" + name).dataset.manual === "true") : [],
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
        renderReview(action, values, response.form);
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
    await rememberChoices(values, filled);
    if (token !== revision) return;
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
  if (target.id.startsWith("review-")) {
    const name = target.id.slice(7);
    edited.review ||= {};
    edited.review[name] = target.value;
    if (name === "category") delete edited.review.subCategory;
    edited.manual = Object.keys(edited.review).filter(key => key in reviewDefaults);
  } else if (["parent", "child"].includes(target.id)) {
    edited.feature = [$("parent").value, $("child").value];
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
chrome.tabs.onActivated.addListener(poll);
document.addEventListener("visibilitychange", poll);
setInterval(poll, 1500);
showSettings(!settings);
