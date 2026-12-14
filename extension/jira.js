// Chrome serializes this function into the tab's isolated world. Never pass AI credentials.
export async function jiraPage(request) {
  const base = new URL(request.jira);
  if (location.origin !== base.origin || !(location.pathname + "/").startsWith(base.pathname.replace(/\/$/, "") + "/")) return null;
  const text = el => (el?.innerText || el?.textContent || "").trim();
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const first = (selectors, root = document) => [...root.querySelectorAll(selectors)].find(visible);
  const get = selectors => text(first(selectors));
  const keyPattern = /^[a-z][a-z0-9_]*-\d+$/i;
  const keyNode = first("#key-val, #issuekey-val, .issue-header [data-issue-key]");
  const key = (keyNode?.dataset.issueKey || text(keyNode)).toUpperCase();
  const summary = get("#summary-val, .issue-header h1, #issue-header h1").slice(0, 600);
  if (!keyPattern.test(key) || !summary) return null;
  const urlKey = new URL(location.href).searchParams.get("selectedIssue")
    || location.pathname.match(/\/(?:issues|browse)\/([a-z][a-z0-9_]*-\d+)(?:\/|$)/i)?.[1];
  if (urlKey && urlKey.toUpperCase() !== key) return null;
  const status = get("#status-val") || get("#opsbar-transitions_more, #opsbar-transitions .aui-dropdown2-trigger");
  const identity = { key, summary, status };
  if (request.mode === "probe" && !request.key) return identity;
  if (request.key !== key || request.summary !== summary || request.status !== status) {
    return { error: "当前问题已变化，请重新分析。" };
  }
  if (request.mode === "probe") return identity;

  const norm = value => String(value || "").replace(/[\s*:：＊]/g, "").toLowerCase();
  const actionId = el => {
    const link = new URL(el.getAttribute("href") || "", location.href);
    return el.id.match(/^action_id_(\d+)$/)?.[1] || link.searchParams.get("action");
  };
  const links = () => [...document.querySelectorAll(
    "a[id^=action_id_], #opsbar-transitions a[href*='WorkflowUIDispatcher'], #opsbar-transitions_more_drop a[href*='WorkflowUIDispatcher']"
  )].filter(el => /^\d+$/.test(actionId(el)));
  const dialogs = () => [...document.querySelectorAll(
    "#workflow-transition-dialog, .jira-dialog, .aui-dialog2, [role=dialog], .aui-dialog"
  )].filter(visible);
  const title = dialog => text(first("h2, .dialog-title, .aui-dialog2-header-main, .dialog-title-text", dialog));
  const matches = (dialog, action) => {
    const formId = dialog.querySelector("input[name=action]")?.value;
    const issueId = dialog.querySelector("input[name=id]")?.value;
    return norm(title(dialog)) === norm(action.name)
      && (!formId || formId === action.id) && (!issueId || !request.issueId || issueId === request.issueId);
  };
  const fieldNames = {
    priority: ["优先级", "priority"], report: ["是否需要自测报告", "是否需自测报告", "selftestreport"],
    feature: ["特性", "feature"], date: ["计划解决日期", "plannedresolutiondate", "计划解决时间"],
    comment: ["备注", "评论", "comment", "添加备注"]
  };
  const kind = label => Object.keys(fieldNames).find(k => fieldNames[k].includes(norm(label)));
  const fieldsOf = dialog => {
    const result = {};
    for (const label of dialog.querySelectorAll("label")) {
      const name = kind(text(label));
      if (!name || result[name]) continue;
      const control = label.control;
      const group = label.closest(".field-group, .group, .form-group") || label.parentElement;
      const candidates = [...group.querySelectorAll("input:not([type=hidden]), select, textarea")];
      if (control && dialog.contains(control) && !candidates.includes(control)) candidates.unshift(control);
      result[name] = candidates;
    }
    for (const [name, selector] of [["comment", "textarea#comment, textarea[name=comment]"], ["priority", "select#priority"]]) {
      const el = dialog.querySelector(selector);
      if (el && !result[name]?.includes(el)) result[name] = [el];
    }
    return result;
  };

  if (request.mode === "read") {
    const api = request.jira + "/rest/api/2/issue/" + encodeURIComponent(key);
    const read = async path => {
      try {
        const res = await fetch(api + path, {
          credentials: "same-origin", redirect: "error", cache: "no-store",
          headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000)
        });
        return res.ok ? await res.json() : null;
      } catch { return null; }
    };
    const [details, workflow] = await Promise.all([
      read("?fields=summary,description,status,priority,resolution,issuetype"),
      read("/transitions?expand=transitions.fields")
    ]);
    const data = details?.fields;
    if (details?.key && details.key !== key) return { error: "问题编号已变化，请刷新 Jira 页面。" };
    const optionsOf = fields => {
      const options = {};
      for (const field of Object.values(fields || {})) {
        const name = kind(field.name);
        if (!["priority", "feature", "report"].includes(name) || !Array.isArray(field.allowedValues)) continue;
        options[name] = field.allowedValues.slice(0, 60).map(item => {
          const value = item.name || item.value;
          return item.children ? [value, item.children.slice(0, 40).map(c => c.value || c.name)] : value;
        });
      }
      return options;
    };
    let transitions = workflow?.transitions?.filter(t => /^\d+$/.test(t.id) && t.name).map(t => ({
      id: String(t.id), name: t.name, to: t.to?.name || "", screen: t.hasScreen === true && !!details?.id,
      options: optionsOf(t.fields)
    }));
    if (!transitions) {
      transitions = [...new Map(links().map(el => {
        const name = text(el.querySelector(".trigger-label, .action-name")) || text(el).split(/\n|→/)[0].trim();
        const id = actionId(el);
        return [id, { id, name, to: "", screen: false, options: {} }];
      })).values()].filter(t => t.name);
    }
    for (const dialog of dialogs()) {
      if (!title(dialog) || !dialog.querySelector("form") || !dialog.querySelector("#comment, [name=action], select#priority")) continue;
      let action = transitions.find(t => norm(t.name) === norm(title(dialog)));
      if (!action && !workflow && (dialog.id === "workflow-transition-dialog" || dialog.querySelector("input[name=action]"))) {
        const id = dialog.querySelector("input[name=action]")?.value || "dialog";
        action = { id, name: title(dialog), to: "", screen: false, options: {} };
        transitions.push(action);
      }
      if (!action) continue;
      for (const [name, controls] of Object.entries(fieldsOf(dialog))) {
        const select = controls.find(el => el.tagName === "SELECT");
        if (select && !action.options[name]) action.options[name] = [...select.options].slice(0, 60).map(text);
      }
    }
    return {
      ...identity, issueId: String(details?.id || ""), transitions,
      description: (typeof data?.description === "string" ? data.description : get("#description-val, #descriptionmodule .mod-content")).slice(0, 6000),
      priority: data?.priority?.name || get("#priority-val"),
      type: data?.issuetype?.name || get("#type-val"),
      resolution: data?.resolution?.name || get("#resolution-val"),
      state: data?.status?.name || status
    };
  }

  const { action, values } = request;
  const dialog = dialogs().find(el => matches(el, action));
  if (!dialog) {
    if (dialogs().length) {
      if (request.mode === "fill") return { waiting: true };
      return { error: "请先关闭其他弹窗，或打开所选流程的表单。" };
    }
    if (request.mode === "fill") return { waiting: true };
    if (!action.screen) return { error: "未确认该流程有表单。请在 Jira 手动打开「" + action.name + "」后再点预填。无表单的流程可能直接提交。" };
    const link = links().find(el => actionId(el) === action.id);
    if (!link) {
      const trigger = first("#opsbar-transitions_more, #opsbar-transitions .aui-dropdown2-trigger");
      if (request.mode === "open" && trigger && !actionId(trigger) && trigger.getAttribute("aria-expanded") !== "true") trigger.click();
      return { waiting: true, menu: true };
    }
    const target = new URL(link.getAttribute("href") || "", location.href);
    const issueId = target.searchParams.get("id");
    if (target.origin !== location.origin || !target.pathname.endsWith("/WorkflowUIDispatcher.jspa")
      || target.searchParams.get("action") !== action.id || (request.issueId && issueId !== request.issueId)) {
      return { error: "无法核对流程链接，请手动打开对应表单后再点预填。" };
    }
    link.click();
    return { waiting: true };
  }
  if (dialog.getAttribute("aria-busy") === "true" || !dialog.querySelector("form, .field-group")) return { waiting: true };
  const fields = fieldsOf(dialog);
  const area = fields.comment?.find(el => el.tagName === "TEXTAREA");
  const group = area?.closest(".field-group, .jira-wikifield, .wiki-edit") || area?.parentElement;
  const frame = group && first("iframe", group);
  const editor = frame?.contentDocument?.body || (group && first("[contenteditable=true]", group));
  if (values.comment && area && !visible(area) && !editor?.isContentEditable && !request.finalAttempt) {
    return { waiting: true };
  }
  const filled = [], skipped = [];
  const update = (el, value) => {
    el.value = value;
    for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
    return el.value === value;
  };
  function select(name, label, wanted, index = 0) {
    if (!wanted) return;
    const el = fieldsOf(dialog)[name]?.filter(e => e.tagName === "SELECT")[index];
    const options = el && !el.disabled ? [...el.options].filter(o => !o.disabled && norm(text(o)) === norm(wanted)) : [];
    const success = options?.length === 1 && (el.value === options[0].value || update(el, options[0].value));
    (success ? filled : skipped).push(label);
  }
  select("priority", "优先级", values.priority);
  select("report", "自测报告", values.report);
  select("feature", "特性", values.feature[0]);
  if (values.feature[0] && filled.includes("特性")) select("feature", "子特性", values.feature[1], 1);
  if (values.date) {
    const input = fields.date?.find(el => el.matches("input[type=text], input[type=date], input:not([type])") && visible(el));
    const value = input?.type === "date" ? values.date : values.date.replaceAll("-", "/");
    const success = input && !input.disabled && !input.readOnly && (input.value === value || (!input.value && update(input, value)));
    (success ? filled : skipped).push("计划解决日期");
  }
  if (values.comment) {
    let success = false;
    if (area && !area.disabled && !area.readOnly && !area.value.trim()) {
      if (editor?.isContentEditable && !text(editor) && !editor.querySelector("img, table, video")) {
        editor.replaceChildren(...values.comment.split("\n").map(line => {
          const p = editor.ownerDocument.createElement("p");
          p.textContent = line;
          return p;
        }));
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        success = update(area, values.comment);
      } else if (!editor && visible(area)) success = update(area, values.comment);
    }
    (success ? filled : skipped).push("备注");
  }
  return { filled, skipped };
}
