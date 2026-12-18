// Chrome serializes this function into the tab's isolated world. Never pass AI credentials.
export async function jiraPage(request) {
  const base = new URL(request.jira);
  if (location.origin !== base.origin || !(location.pathname + "/").startsWith(base.pathname.replace(/\/$/, "") + "/")) return null;
  const text = el => (el?.innerText || el?.textContent || "").trim();
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  const first = (selectors, root = document) => [...root.querySelectorAll(selectors)].find(visible);
  const get = selectors => text(first(selectors));
  const keyPattern = /^[a-z][a-z0-9_]*-\d+$/i;
  const currentKey = () => {
    const node = first("#key-val, #issuekey-val, .issue-header [data-issue-key]");
    return (node?.dataset.issueKey || text(node)).toUpperCase();
  };
  const key = currentKey();
  const summary = get("#summary-val, .issue-header h1, #issue-header h1").slice(0, 600);
  if (!keyPattern.test(key) || !summary) return null;
  const urlKey = new URL(location.href).searchParams.get("selectedIssue")
    || location.pathname.match(/\/(?:issues|browse)\/([a-z][a-z0-9_]*-\d+)(?:\/|$)/i)?.[1];
  if (urlKey && urlKey.toUpperCase() !== key) return null;
  const menuSelector = "#opsbar-transitions_more, #opsbar-transitions .aui-dropdown2-trigger, #opsbar-transitions_more_drop_trigger";
  const status = get("#status-val") || get(menuSelector);
  const identity = { key, summary, status };
  if ((request.mode !== "probe" || request.key) &&
      (request.key !== key || request.summary !== summary || request.status !== status)) {
    return { error: "当前问题已变化，请重新分析。" };
  }
  if (request.mode === "probe" && !request.action) return identity;

  const norm = value => String(value || "").replace(/[\s*:：＊]/g, "").toLowerCase();
  const actionId = el => {
    const link = new URL(el.getAttribute("href") || "", location.href);
    return el.id.match(/^action_id_(\d+)$/)?.[1] || link.searchParams.get("action");
  };
  const links = () => [...document.querySelectorAll(
    "a[id^=action_id_], #opsbar-transitions a[href*='WorkflowUIDispatcher'], #opsbar-transitions_more_drop a[href*='WorkflowUIDispatcher'], .aui-dropdown2 a[href*='WorkflowUIDispatcher']"
  )].filter(el => /^\d+$/.test(actionId(el)));
  const dialogs = () => [...document.querySelectorAll(
    "#workflow-transition-dialog, [id^=workflow-transition-][id$=-dialog], .jira-dialog, .aui-dialog2, [role=dialog], .aui-dialog"
  )].filter(visible);
  const title = dialog => text(first("h2, .dialog-title, .aui-dialog2-header-main, .dialog-title-text", dialog));
  const matches = (dialog, action, expectedId = request.issueId) => {
    const formId = dialog.querySelector("input[name=action]")?.value || dialog.id.match(/^workflow-transition-(\d+)-dialog$/)?.[1];
    const issueId = dialog.querySelector("input[name=id]")?.value;
    return norm(title(dialog)) === norm(action.name)
      && (!formId || formId === action.id) && (!issueId || !expectedId || issueId === expectedId);
  };
  const fieldNames = {
    priority: ["优先级", "priority"], report: ["是否需要自测报告", "是否需自测报告", "selftestreport"],
    feature: ["特性", "特性/子特性", "feature"], child: ["子特性", "subfeature"],
    closeType: ["关闭类型", "closetype", "closuretype"],
    fixVersions: ["合入的版本", "合入版本", "修复版本", "fixversions", "fixversion/s"],
    hardwareVersion: ["合入硬件版本"], releaseTest: ["正式版本自测结果"],
    date: ["计划解决日期", "plannedresolutiondate", "计划解决时间"],
    comment: ["备注", "评论", "comment", "添加备注"]
  };
  const reviewLabels = request.reviewLabels || {};
  for (const [id, label] of Object.entries(reviewLabels)) fieldNames[id] = [norm(label)];
  const isReview = action => norm(action.name) === "modifyreview";
  const isRegression = action => norm(action.name) === "regressiontest";
  const reviewSelects = ["stage", "department", "domain", "category", "module", "method"];
  const regressionSelects = ["department", "category", "closeType"];
  const choiceNames = action => {
    const names = ["priority", "report", "feature", "child"];
    if (isReview(action)) names.push(...reviewSelects, "subCategory");
    if (isRegression(action)) names.push(...regressionSelects, "subCategory");
    return names;
  };
  // Fallbacks for the local Jira screen when transition metadata is incomplete.
  const known = {
    feature: "customfield_10438", stage: "customfield_10150", department: "customfield_10120",
    domain: "customfield_10154", category: "customfield_10128", changes: "customfield_10131",
    scope: "customfield_10136", module: "customfield_10132", tests: "customfield_10137",
    selfTest: "customfield_10133", method: "customfield_11233", cause: "customfield_11413",
    risk: "customfield_11414", solution: "customfield_11415",
    hardwareVersion: "customfield_10140", releaseTest: "customfield_11417"
  };
  const kind = label => Object.keys(fieldNames).find(k =>
    fieldNames[k].includes(norm(label).replace(/[（(]?(?:required|必填项?|必需|必选项?)[）)]?$/, ""))
  );
  const fieldsOf = (dialog, ids = request.action?.fields || {}) => {
    const result = {};
    const controls = [...dialog.querySelectorAll("input:not([type=hidden]), select, textarea")];
    const fallback = base.hostname === "192.168.2.70" ? known : {};
    for (const [name, id] of Object.entries({ fixVersions: "fixVersions", ...fallback, ...ids })) {
      const related = controls.filter(el => el.id === id || el.name === id ||
        (["feature", "category"].includes(name) && (el.name.startsWith(id + ":") || el.id.startsWith(id + ":"))));
      if (related.length) result[name] = related;
    }
    for (const label of dialog.querySelectorAll("label")) {
      const name = kind(text(label));
      if (!name || (result[name] && (!["feature", "category"].includes(name) || result[name].length >= 2))) continue;
      const control = label.control;
      const group = label.closest(".field-group, .group, .form-group") || label.parentElement;
      const candidates = [...group.querySelectorAll("input:not([type=hidden]), select, textarea")];
      if (control && dialog.contains(control) && !candidates.includes(control)) candidates.unshift(control);
      if (control && dialog.contains(control) && !["feature", "category"].includes(name)) result[name] = [control];
      else if (!result[name] || candidates.length > result[name].length) result[name] = candidates;
    }
    for (const [name, selector] of [["comment", "textarea#comment, textarea[name=comment]"], ["priority", "select#priority"]]) {
      const el = dialog.querySelector(selector);
      if (el && !result[name]?.includes(el)) result[name] = [el];
    }
    return result;
  };
  const realOption = o => o && !o.matches(":disabled") && o.value && o.value !== "-1" &&
    !/^(请选择|select)$/i.test(text(o)) && !(o.value === text(o) && /^(无|none)$/i.test(text(o)));
  const readSelect = el => [...el.options].filter(realOption).map(text);
  const releaseInput = controls => controls?.find(el => el.matches("textarea, input[type=text], input:not([type])"));
  const selectedVersions = el => el ? [...el.selectedOptions].filter(realOption).map(text).join(", ") : "";
  const choiceId = /^(?:resolution|customfield_\d+)(?::1)?$/;
  function inspectChoices(dialog, action) {
    const fields = fieldsOf(dialog, action.fields);
    const options = {}, current = {}, extra = {}, controls = new Set();
    const add = (name, el) => {
      if (!el || el.multiple || controls.has(el)) return;
      controls.add(el);
      options[name] = readSelect(el);
      if (!el.matches(":disabled") && realOption(el.selectedOptions[0])) current[name] = text(el.selectedOptions[0]);
    };
    for (const name of choiceNames(action)) {
      const selects = fields[name]?.filter(e => e.tagName === "SELECT") || [];
      add(name, selects[0]);
      if (name === "feature") add("child", selects[1]);
      if (name === "category") add("subCategory", selects[1]);
    }
    // Include other required Jira dropdowns, but never user pickers, comment
    // visibility, free text, or unrelated controls on the page.
    for (const el of dialog.querySelectorAll("select:not([multiple])")) {
      const id = el.name || el.id;
      if (controls.has(el) || !choiceId.test(id) || action.excluded?.includes(id)) continue;
      const parent = id.replace(/:1$/, "");
      const group = el.closest(".field-group, .form-group, .group");
      const label = el.labels[0] || group?.querySelector("label");
      const required = action.extra?.[parent] || extra[parent] || el.required ||
        el.getAttribute("aria-required") === "true" || label?.querySelector(".aui-icon-required, .required") ||
        /(?:required|必填|[*＊])/i.test(text(label));
      if (!required) continue;
      const title = action.extra?.[parent] || extra[parent] || text(label).replace(/(?:required|必填项?|[*＊]|[:：])+/gi, "").trim() || id;
      extra[id] = title + (parent === id ? "" : "（二级）");
      add(id, el);
    }
    // Keep issue-specific versions and test evidence out of saved dropdown choices.
    const release = {};
    if (isRegression(action)) {
      const versions = fields.fixVersions?.find(el => el.tagName === "SELECT");
      if (fields.fixVersions || dialog.querySelector("#fixVersions-textarea")) {
        release.fixVersions = selectedVersions(versions);
        if (versions) options.fixVersions = readSelect(versions);
      }
      for (const name of ["hardwareVersion", "releaseTest"]) {
        const el = releaseInput(fields[name]);
        if (el) release[name] = el.value;
      }
    }
    return { options, current, extra, hasDate: !!fields.date, release };
  }

  if (request.mode === "probe") {
    const dialog = dialogs().find(el => matches(el, request.action));
    if (dialog && dialog.getAttribute("aria-busy") !== "true" && dialog.querySelector("form #comment, form select, form textarea")) {
      identity.form = inspectChoices(dialog, request.action);
    }
    return identity;
  }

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
      read("?fields=summary,description,status,priority,resolution,issuetype,updated"),
      read("/transitions?expand=transitions.fields")
    ]);
    const data = details?.fields;
    if (currentKey() !== key || (details?.key && details.key !== key)) return { error: "问题编号已变化，请刷新 Jira 页面。" };
    let transitions = workflow?.transitions?.filter(t => /^\d+$/.test(t.id) && t.name).map(t => {
      const fields = {}, required = [], options = {}, extra = {}, excluded = [];
      const choices = choiceNames(t);
      let customScreen = false;
      for (const [id, field] of Object.entries(t.fields || {})) {
        const name = id === "fixVersions" ? id : kind(field.name);
        // Jira Server can omit hasScreen. Editable custom fields can prove a
        // screen exists even when the draft has no mapping for those fields.
        const custom = /^customfield_\d+$/.test(id);
        const editable = field.operations == null ? !!name :
          Array.isArray(field.operations) && field.operations.includes("set");
        if (custom && editable) customScreen = true;
        if (field.required) required.push(name || id);
        if (name && (custom || id === "priority" || id === "comment" || id === "resolution" || id === "fixVersions")) fields[name] = id;
        const supported = choices.includes(name) || (isRegression(t) && ["fixVersions", "hardwareVersion", "releaseTest"].includes(name));
        if (!supported && choiceId.test(id)) {
          if (["user", "array", "group"].includes(field.schema?.type) || (field.operations && !editable)) excluded.push(id);
          else if (field.required && field.name) extra[id] = field.name;
        }
        if ((!supported && !extra[id]) || !Array.isArray(field.allowedValues)) continue;
        options[supported ? name : id] = field.allowedValues.map(item => {
          const value = item.name || item.value;
          return item.children ? [value, item.children.map(c => c.value || c.name)] : value;
        });
      }
      const screen = !!details?.id && (t.hasScreen === true || (t.hasScreen == null && customScreen));
      return {
        id: String(t.id), name: t.name, to: t.to?.name || "", screen, fields,
        options, required, extra, excluded
      };
    });
    if (!transitions) {
      transitions = [...new Map(links().map(el => {
        const name = text(el.querySelector(".trigger-label, .action-name")) || text(el).split(/\n|→/)[0].trim();
        const id = actionId(el);
        return [id, { id, name, to: "", screen: false, options: {} }];
      })).values()].filter(t => t.name);
    }
    for (const dialog of dialogs()) {
      if (!title(dialog) || !dialog.querySelector("form") || !dialog.querySelector("#comment, [name=action], select#priority, [name=fixVersions], #fixVersions, [id^=customfield_]")) continue;
      let action = transitions.find(t => matches(dialog, t, String(details?.id || "")));
      const dialogId = dialog.id.match(/^workflow-transition-(\d+)-dialog$/)?.[1];
      if (!action && !workflow && (dialogId || dialog.id === "workflow-transition-dialog" || dialog.querySelector("input[name=action]"))) {
        const id = dialog.querySelector("input[name=action]")?.value || dialogId || "dialog";
        action = { id, name: title(dialog), to: "", screen: false, options: {} };
        transitions.push(action);
      }
      if (!action) continue;
      action.open = true;
      action.form = inspectChoices(dialog, action);
    }
    // This listener lives in Chrome's isolated world. Refresh replaces the
    // previous issue's listener, including on Jira's single-page navigation.
    globalThis.jiraFlowListener?.abort();
    const listener = globalThis.jiraFlowListener = new AbortController();
    const capture = event => {
      const form = event.type === "submit" ? event.target : event.target.closest("button[type=submit], input[type=submit]")?.form;
      if (!form || form.matches(":invalid") || currentKey() !== key) return;
      const dialog = dialogs().find(el => el.contains(form) && title(el));
      const issueId = String(details?.id || "");
      const action = dialog && transitions.find(t => matches(dialog, t, issueId));
      if (!action || !/^\d+$/.test(action.id)) return;
      const { current: choices } = inspectChoices(dialog, action);
      chrome.runtime.sendMessage({
        type: "workflow-submit", jira: request.jira, key, issueId, choices,
        action: { id: action.id, name: action.name, to: action.to },
        state: data?.status?.name || status, updated: data?.updated
      }).catch(() => {});
    };
    // Some Jira dialogs handle the submit button through AJAX without firing submit.
    for (const type of ["submit", "click"]) document.addEventListener(type, capture, { capture: true, signal: listener.signal });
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
    const candidates = links().filter(el => actionId(el) === action.id && !el.matches("[aria-disabled=true], .disabled"));
    const valid = candidates.filter(el => {
      const target = new URL(el.getAttribute("href") || "", location.href);
      return target.origin === location.origin && target.pathname === base.pathname.replace(/\/$/, "") + "/secure/WorkflowUIDispatcher.jspa"
        && target.searchParams.get("action") === action.id && target.searchParams.get("id") === request.issueId;
    });
    const trigger = first(menuSelector);
    const canExpand = trigger && !actionId(trigger) && trigger.getAttribute("aria-expanded") !== "true";
    if (request.mode === "open" && !valid.some(visible) && canExpand) {
      trigger.click();
      return { waiting: true, menu: true };
    }
    const link = valid.find(visible) || valid[0];
    if (!link) {
      if (!candidates.length && !request.finalAttempt) return { waiting: true, menu: true };
      return { error: "无法核对当前问题的流程链接，请在 Jira 打开「" + action.name + "」后再次点击填写。" };
    }
    link.click();
    return { waiting: true };
  }
  if (dialog.getAttribute("aria-busy") === "true" || !dialog.querySelector("form, .field-group")) return { waiting: true };
  const fields = fieldsOf(dialog);
  if (!request.inspected) return { form: inspectChoices(dialog, action) };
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
    if (isRegression(action) && !choiceId.test(name) && !fields[name]) return;
    if (!wanted) {
      if (action.required?.includes(name) || choiceId.test(name)) skipped.push(label);
      return;
    }
    const el = choiceId.test(name)
      ? [...dialog.querySelectorAll("select")].find(e => (e.name || e.id) === name)
      : fieldsOf(dialog)[name]?.filter(e => e.tagName === "SELECT")[index];
    const options = el && !el.matches(":disabled") ? [...el.options].filter(o => {
      if (el.multiple || !realOption(o)) return false;
      const value = norm(text(o));
      if (value === norm(wanted)) return true;
      if (name !== "report") return false;
      return wanted === "是" ? /^(yes|是yes|yes是)$/.test(value) : wanted === "否" && /^(no|否no|no否)$/.test(value);
    }) : [];
    const success = options?.length === 1 && (el.value === options[0].value || update(el, options[0].value));
    (success ? filled : skipped).push(label);
  }
  select("priority", "优先级", values.priority);
  select("report", "自测报告", values.report);
  const feature = values.feature;
  const beforeFeature = fields.feature?.find(el => el.tagName === "SELECT")?.value;
  if (fields.feature || !fields.child) select("feature", "特性", feature[0]);
  if (isRegression(action) && !request.finalAttempt && filled.includes("特性") &&
      beforeFeature !== fieldsOf(dialog).feature?.find(el => el.tagName === "SELECT")?.value) return { waiting: true };
  if (feature[1]) {
    if (!feature[0] || !fields.feature || filled.includes("特性")) {
      if (fields.child) select("child", "子特性", feature[1]);
      else select("feature", "子特性", feature[1], 1);
      if (skipped.includes("子特性") && !request.finalAttempt) return { waiting: true };
    } else skipped.push("子特性");
  }
  for (const [id, wanted] of Object.entries(values.extra || {})) {
    const label = action.extra[id];
    if (!choiceId.test(id) || !label) continue;
    if (id.endsWith(":1") && skipped.includes(action.extra[id.slice(0, -2)])) continue;
    select(id, label, wanted);
    if (id.endsWith(":1") && skipped.includes(label) && !request.finalAttempt) return { waiting: true };
  }
  const verify = [];
  if (isRegression(action) && values.regression) {
    const { fixVersions, hardwareVersion, releaseTest } = values.regression;
    if (fixVersions != null) {
      const el = fields.fixVersions?.find(e => e.tagName === "SELECT" && !e.matches(":disabled"));
      const selected = selectedVersions(el);
      let success = !!selected && selected === fixVersions;
      // AUI's search box is not a submitted version. Only select an exact Jira option.
      if (el && fixVersions && !selected) {
        const candidates = [...el.options].filter(o => realOption(o) && text(o) === fixVersions);
        success = candidates.length === 1 && update(el, candidates[0].value) && candidates[0].selected;
      }
      (success ? filled : skipped).push("合入的版本");
    }
    for (const [name, label, wanted] of [
      ["hardwareVersion", "合入硬件版本", hardwareVersion], ["releaseTest", "正式版本自测结果", releaseTest]
    ]) {
      if (wanted == null || (!wanted && name === "hardwareVersion")) continue;
      const el = releaseInput(fields[name]);
      const old = el?.value.trim();
      const empty = value => !value || (name === "releaseTest" && /^【正式版本自测结果】[：:]?$/.test(value));
      const success = !empty(wanted) && el && !el.matches(":disabled") && !el.readOnly &&
        (old === wanted || (empty(old) && update(el, wanted)));
      (success ? filled : skipped).push(label);
    }
  }
  const choices = isRegression(action) ? values.regression : isReview(action) ? values.review : null;
  if (choices) {
    for (const name of isRegression(action) ? regressionSelects : reviewSelects) {
      const label = name === "closeType" ? "关闭类型" : reviewLabels[name];
      if (!fields[name] && (isRegression(action) || !action.required?.includes(name))) continue;
      if (!choices[name]) {
        skipped.push(label);
        continue;
      }
      const before = fields[name]?.find(el => el.tagName === "SELECT")?.value;
      select(name, label, choices[name]);
      if (name !== "category" || !filled.includes(label)) continue;
      const refreshed = fieldsOf(dialog);
      const [parent, nested] = refreshed.category.filter(el => el.tagName === "SELECT");
      const child = refreshed.subCategory?.find(el => el.tagName === "SELECT") || nested;
      // Jira populates the dependent select asynchronously after the parent changes.
      if (!request.finalAttempt && before !== parent.value) return { waiting: true };
      if (!choices.subCategory) {
        if (child) skipped.push(reviewLabels.subCategory);
        continue;
      }
      if (!request.finalAttempt && (!child || !readSelect(child).length)) return { waiting: true };
      if (child && child !== nested) select("subCategory", reviewLabels.subCategory, choices.subCategory);
      else select(name, reviewLabels.subCategory, choices.subCategory, 1);
      if (skipped.includes(reviewLabels.subCategory) && !request.finalAttempt) return { waiting: true };
    }
  }
  if (isReview(action) && values.review) {
    const review = values.review;
    const templates = {
      tests: /^【测试步骤】[:：]【注意事项】[:：]$/,
      selfTest: /^【验证步骤】[:：]【实测结果】[:：]【验证结论】[:：]$/,
      cause: /^描述产生问题的技术原因$/,
      risk: /^详述风险等级[（(]高，中，低[）)]和风险内容低概率\/高概率导致XX功能失效\/性能降低，xxx时引起xxx失败，影响xx业务。$/,
      solution: /^[（(]用技术语言对解决方式扩展说明，描述具体的解决方案[）)]功能删减：对某功能进行删除或者disable；规避：未能达到客户要求，但可确保问题不再发生，或问题发生可快速解决；优化：未直接解决问题，通过其他相关功能代码增删改，可达到客户要求；修正：问题本身相关代码增删改以达到客户要求；$/
    };
    for (const name of ["changes", "scope", "tests", "selfTest", "cause", "risk", "solution"]) {
      const label = reviewLabels[name];
      if (!fields[name] && !action.required?.includes(name)) continue;
      const el = fields[name]?.find(e => e.matches("textarea, input[type=text]"));
      if (!el || el.disabled || el.readOnly) {
        skipped.push(label);
        continue;
      }
      const old = el.value.trim();
      const compact = old.replace(/\s+/g, "");
      let wanted = review[name];
      const mergeTemplate = name === "changes" && /^【Gerrit地址】/.test(old) &&
        old.includes("【Merged branch*】") && old.includes("【Commit ID*】") && !old.includes("【修改说明】");
      if (mergeTemplate && wanted) wanted = old + "\n" + wanted;
      if (old && old !== wanted && !mergeTemplate && !templates[name]?.test(compact)) {
        if (name === "selfTest" && /待填写|待确认/.test(old)) verify.push("实测结果和验证结论");
        if (name === "changes") verify.push("合入分支和 Commit ID");
        continue;
      }
      const success = wanted && (old === wanted || update(el, wanted));
      (success ? filled : skipped).push(label);
      if (name === "changes") verify.push("合入分支和 Commit ID");
      if (name === "selfTest") verify.push("实测结果和验证结论");
    }
  }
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
  // Some Jira screens expose child options only after the parent has changed.
  const updatedForm = isRegression(action) ? inspectChoices(dialog, action) : undefined;
  return { filled, skipped, verify, updatedForm };
}
