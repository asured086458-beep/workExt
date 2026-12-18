import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { jiraPage } from "../extension/jira.js";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 380, height: 850 }, timezoneId: "Asia/Shanghai" });
  const jira = await context.newPage();
  const panel = await context.newPage();
  const jiraUrl = "https://jira.example/projects/TEST/issues/TEST-8";
  const calls = [], errors = [];
  let moved = false;
  panel.on("pageerror", error => errors.push(error));
  jira.on("pageerror", error => errors.push(error));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "https://panel.example") {
      const file = url.pathname.slice(1);
      if (!["panel.html", "panel.css", "panel.js", "ai.js", "jira.js", "project.js", "analysis-cache.js", "review.js", "choices.js"].includes(file)) return route.abort();
      return route.fulfill({
        body: await readFile(new URL("../extension/" + file, import.meta.url)),
        contentType: file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"
      });
    }
    if (url.origin === "https://jira.example") {
      assert.equal(req.method(), "GET");
      if (moved && url.pathname.endsWith("/transitions")) return route.fulfill({ json: { transitions: [
        { id: "41", name: "Regression Test", to: { name: "测试人员回归测试" }, fields: {
          fixVersions: { name: "合入的版本", required: true, operations: ["set", "add", "remove"],
            allowedValues: [{ name: "APP 1.1" }, { name: "APP 1.10" }] },
          customfield_10140: { name: "合入硬件版本", operations: ["set"] },
          customfield_11417: { name: "正式版本自测结果", required: true, operations: ["set"] }
        } },
        { id: "51", name: "CCB Review", fields: {
          comment: { name: "备注", operations: ["set"] },
          customfield_10140: { name: "合入硬件版本", operations: [] }
        } }
      ] } });
      if (url.pathname.endsWith("/transitions")) return route.fulfill({ json: { transitions: [
        { id: "21", name: "Analysis And Modify", to: { name: "开发人员定位修改" }, hasScreen: true,
          fields: { priority: { name: "优先级", allowedValues: [{ name: "中" }, { name: "高" }] } } },
        { id: "31", name: "Back", hasScreen: false, fields: { customfield_7: { name: "特性" } } },
        { id: "121", name: "Modify Review", to: { name: "审核人员审核" }, hasScreen: true, fields: {
          customfield_10438: { name: "特性", allowedValues: [{ value: "IOT", children: [{ value: "APP" }] }] },
          customfield_10120: { name: "问题责任部门", required: true, allowedValues: [{ value: "AI研究院 Al Research" }] },
          customfield_10128: { name: "缺陷分类", required: true, allowedValues: [
            { value: "软件问题 SoftwareIssue", children: [{ value: "数据业务 Data Service" }] }
          ] },
          customfield_11233: { name: "解决方式", required: true, allowedValues: [{ value: "优化" }, { value: "修正" }] }
        } },
        { id: "41", name: "Regression Test", to: { name: "测试人员回归测试" }, fields: {
          priority: { name: "优先级", allowedValues: [{ name: "中" }, { name: "高" }] },
          customfield_10120: { name: "问题责任部门", required: true, allowedValues: [{ value: "研发部" }, { value: "测试部" }] },
          customfield_10128: { name: "缺陷分类", required: true, allowedValues: [
            { value: "硬件", children: [{ value: "电源" }] },
            { value: "软件", children: [{ value: "网络" }, { value: "显示" }] }
          ] },
          customfield_77: { name: "关闭类型", required: true, allowedValues: [{ value: "已修复" }, { value: "重复" }] },
          customfield_7: { name: "特性", allowedValues: [
            { value: "设备", children: [{ value: "升级" }] }, { value: "App", children: [{ value: "权限" }] },
            { value: "IOT", children: [...Array.from({ length: 50 }, (_, i) => ({ value: "other" + i })), { value: "APP" }] }
          ] },
          customfield_8: { name: "计划解决日期" },
          customfield_9: { name: "是否需要自测报告" },
          customfield_10: { name: "验证方式", required: true, allowedValues: [{ value: "自动" }, { value: "手动" }] }
        } }
      ] } });
      if (url.search === "?fields=status,updated") return route.fulfill({
        headers: { "Access-Control-Allow-Origin": "https://panel.example", "Access-Control-Allow-Credentials": "true" },
        json: { key: url.pathname.split("/").pop(), id: "88", fields: {
          status: { name: url.pathname.endsWith("TEST-9") ? "审核人员审核" : "测试人员回归测试" }
        } }
      });
      if (url.pathname.startsWith("/rest/")) return route.fulfill({
        json: { id: "88", key: url.pathname.split("/").pop(), fields: { description: "转移后仍可操作", priority: { name: "中" } } }
      });
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<div id="key-val">TEST-8</div><h1 id="summary-val">权限转移后，原用户仍可操作开关</h1><div id="status-val">领域接口人分配</div><a id="action_id_21" href="/secure/WorkflowUIDispatcher.jspa?id=88&action=21">Analysis And Modify</a>' });
    }
    if (url.href === "https://model.example/v1/chat/completions") {
      calls.push(req.postDataJSON());
      const { targetId } = JSON.parse(calls.at(-1).messages[1].content);
      assert.equal(req.headers().authorization, "Bearer mock-key");
      return route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { choices: [{ message: { content: JSON.stringify({
          analysis: "旧用户仍可操作开关，可能是权限缓存未刷新。", id: targetId, days: 2, report: "是",
          priority: "高", reason: "缺陷可复现，尚未修复。", comment: targetId === "21" ? "核对转移后的权限。" : "当前流程 " + targetId,
          review: { risk: "中，检查权限缓存。", solution: "刷新权限缓存。", steps: "重新登录后检查权限。" },
          commonComment: "核查权限。", drafts: [{ id: "41", feature: ["设备", "升级"], comment: "回归转移前后两个账号的权限。" }]
        }) } }] }
      });
    }
    return route.abort();
  });
  await jira.goto(jiraUrl);
  await jira.exposeFunction("sendSubmission", message => panel.evaluate(async data => {
    const { recordSubmission } = await import("./choices.js");
    return recordSubmission(data, { url: "https://jira.example/browse/TEST-9", tab: { id: 1 }, frameId: 0 });
  }, message));
  await jira.evaluate(() => {
    window.chrome.runtime = { sendMessage: window.sendSubmission };
    window.submits = 0;
    document.addEventListener("submit", e => { e.preventDefault(); window.submits++; });
    document.querySelector("a").onclick = event => {
      event.preventDefault();
      document.body.insertAdjacentHTML("beforeend", [
        '<div class="jira-dialog" role="dialog"><h2>Analysis And Modify</h2><form>',
        '<input name="action" type="hidden" value="21"><input id="assignee" value="当前用户">',
        '<div class="field-group"><label>优先级*</label><select id="priority"><option>中</option><option>高</option></select></div>',
        '<div class="field-group"><label>计划解决日期*</label><input id="due" type="text"></div>',
        '<div class="field-group"><label>是否需要自测报告*</label><select id="report"><option>无</option><option>是</option></select></div>',
        '<div class="field-group"><label>备注</label><textarea id="comment" hidden></textarea><iframe srcdoc="<body contenteditable=true></body>"></iframe></div>',
        '<button type="submit">提交</button></form></div>'
      ].join(""));
    };
  });
  await panel.exposeFunction("invoke", args => jira.evaluate(jiraPage, args));
  await panel.addInitScript(url => {
    const getFile = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = function () {
      sessionStorage.reads = Number(sessionStorage.reads || 0) + 1;
      return getFile.call(this);
    };
    window.showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      const project = await root.getDirectoryHandle("Demo", { create: true });
      const src = await project.getDirectoryHandle("src", { create: true });
      for (const [dir, code] of [[project, "val owner = outsideScope"], [src, "fun isOwner() = role == OWNER"]]) {
        const file = await dir.getFileHandle("Owner.kt", { create: true });
        const stream = await file.createWritable();
        await stream.write(code);
        await stream.close();
      }
      return project;
    };
    Object.assign(window.chrome, {
      permissions: { request: async () => true, getAll: async () => ({ origins: [] }) },
      tabs: { query: async () => [{ id: 1, url }], onActivated: { addListener() {} } },
      scripting: { executeScript: async ({ args }) => [{ result: await window.invoke(args[0]) }] },
      storage: { session: {
        get: async key => key === null ? JSON.parse(sessionStorage.cache || "{}") :
          { [key]: JSON.parse(sessionStorage.cache || "{}")[key] },
        set: async data => { sessionStorage.cache = JSON.stringify({ ...JSON.parse(sessionStorage.cache || "{}"), ...data }); },
        clear: async () => sessionStorage.removeItem("cache")
      }, local: {
        onChanged: { addListener() {} },
        remove: async keys => {
          const settings = JSON.parse(localStorage.getItem("settings") || "{}");
          for (const key of keys) delete settings[key];
          localStorage.setItem("settings", JSON.stringify(settings));
        },
        get: async () => JSON.parse(localStorage.getItem("settings") || "{}"),
        set: async data => localStorage.setItem("settings", JSON.stringify({ ...JSON.parse(localStorage.getItem("settings") || "{}"), ...data }))
      } }
    });
  }, jiraUrl);
  panel.setDefaultTimeout(6000);
  await panel.clock.setFixedTime(new Date("2026-12-18T23:59:00+08:00"));
  await panel.goto("https://panel.example/panel.html");
  await panel.fill("#jira", "https://jira.example");
  await panel.fill("#endpoint", "https://model.example/v1");
  await panel.fill("#key", "mock-key");
  await panel.fill("#model", "test");
  assert.equal(await panel.locator("#auto, #autoCode").count(), 0);
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  assert.equal(await panel.innerText("#summary"), "权限转移后，原用户仍可操作开关");
  assert.equal(await panel.inputValue("#action"), "");
  assert.ok(await panel.isHidden("#analyze"));
  await panel.evaluate(() => document.querySelector("#analyze").click());
  await panel.selectOption("#action", "121");
  assert.ok(await panel.isVisible("#analyze"));
  assert.ok(await panel.isHidden("#regression-department"));
  assert.ok(await panel.isHidden("#regression"));
  assert.equal(await panel.inputValue("#review-method"), "");
  assert.equal(await panel.inputValue("#review-scope"), "无");
  await panel.selectOption("#action", "41");
  assert.ok(await panel.isVisible("#analyze"));
  assert.equal(await panel.inputValue("#date"), "2026-12-18");
  await panel.clock.setFixedTime(new Date("2026-12-19T00:01:00+08:00"));
  await panel.waitForFunction(() => document.querySelector("#date").value === "2026-12-19");
  await panel.fill("#date", "2026-12-25");
  assert.equal(calls.length, 0);
  await panel.selectOption("#action", "21");
  await panel.waitForSelector("#analyze");
  assert.equal(calls.length, 0);
  await panel.click("#analyze");
  await panel.waitForSelector("#insight");
  assert.equal(await panel.inputValue("#action"), "21");
  assert.equal(await panel.inputValue("#date"), "2026-12-19");
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#date"), "2026-12-25");
  assert.equal(calls.length, 1);
  assert.ok(!JSON.stringify(calls).includes("mock-key"));
  assert.equal(await panel.locator("#draft #apply").innerText(), "按草稿选择流程并填写 Jira");
  await panel.selectOption("#action", "31");
  await panel.click("#apply");
  await panel.getByText(/未确认该流程/).waitFor();
  assert.equal(await jira.locator("form").count(), 0);
  await panel.selectOption("#action", "21");
  await panel.click("#apply");
  await panel.getByText(/尚未提交/).waitFor();
  assert.equal(await jira.inputValue("#assignee"), "当前用户");
  assert.equal(await jira.inputValue("#priority"), "高");
  assert.equal(await jira.inputValue("#report"), "是");
  assert.equal(await jira.inputValue("#due"), "2026/12/19");
  assert.equal(await jira.frameLocator("iframe").locator("body").innerText(), "核对转移后的权限。");
  await jira.fill("#due", "2027/01/01");
  await panel.fill("#comment", "替换尝试");
  await panel.click("#apply");
  await panel.getByText(/请手动检查/).waitFor();
  assert.equal(await jira.inputValue("#due"), "2027/01/01");
  assert.equal(await jira.inputValue("#comment"), "核对转移后的权限。");
  assert.equal(await jira.evaluate(() => window.submits), 0);
  await panel.reload();
  await panel.waitForSelector("#result");
  assert.equal(await panel.inputValue("#action"), "21");
  assert.ok(await panel.isVisible("#analyze"));
  assert.equal(calls.length, 1);
  await jira.evaluate(() => {
    document.querySelector(".jira-dialog").remove();
    history.replaceState({}, "", "/browse/TEST-9");
    document.querySelector("#key-val").textContent = "TEST-9";
    document.querySelector("h1").textContent = "新问题";
  });
  await panel.getByText("TEST-9").waitFor();
  await panel.waitForSelector("#result");
  assert.equal(calls.length, 1);
  await jira.evaluate(() => { document.querySelector("h1").textContent = "Owner 权限异常"; });
  await panel.click("#setup");
  await panel.click("#choose");
  await panel.fill("#projectPath", "../private");
  await panel.click("[type=submit]");
  await panel.getByText(/请输入项目内的相对子路径/).waitFor();
  await panel.fill("#projectPath", "src");
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  await panel.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("settings"));
    data.connection.auto = true;
    data.connection.project.autoCode = true;
    localStorage.setItem("settings", JSON.stringify(data));
  });
  await panel.reload();
  await panel.waitForSelector("#result");
  // Switch away before the asynchronous Jira identity check completes.
  await panel.selectOption("#action", "21");
  await panel.evaluate(() => {
    document.querySelector("#analyze").click();
    const action = document.querySelector("#action");
    action.value = "41";
    action.dispatchEvent(new Event("change"));
  });
  assert.ok(await panel.isVisible("#analyze"));
  assert.ok(await panel.isEnabled("#apply"));
  await panel.selectOption("#action", "41");
  await panel.selectOption("#action", "21");
  assert.equal(await panel.evaluate(() => sessionStorage.reads), undefined);
  assert.equal(calls.length, 1);
  await panel.click("#prepare");
  await panel.waitForSelector("#snippets summary");
  assert.equal(await panel.innerText("#projectName"), "Demo/src");
  assert.equal(await panel.innerText("#mode"), "手动分析");
  assert.equal(calls.length, 1);
  const preview = JSON.parse(await panel.textContent("#preview"));
  assert.deepEqual(preview.sourceCode, [{ path: "src/Owner.kt", startLine: 1, code: "fun isOwner() = role == OWNER" }]);
  await panel.click("#analyze");
  await panel.waitForSelector("#insight");
  assert.deepEqual(JSON.parse(calls[1].messages[1].content), preview);
  await panel.fill("#comment", "我的定位草稿");
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#parent"), "");
  assert.equal(await panel.inputValue("#child"), "");
  assert.equal(await panel.inputValue("#comment"), "回归转移前后两个账号的权限。");
  await panel.selectOption("#action", "21");
  assert.equal(await panel.inputValue("#comment"), "我的定位草稿");
  assert.equal(calls.length, 2);
  await panel.click("#setup");
  assert.equal(await panel.locator("#auto, #autoCode").count(), 0);
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  await panel.reload();
  await panel.waitForSelector("#result");
  assert.equal(calls.length, 2);
  assert.equal(await panel.evaluate(() => sessionStorage.reads), "1");
  assert.doesNotMatch(await panel.evaluate(() => sessionStorage.cache), /fun isOwner|mock-key/);
  moved = true;
  await jira.evaluate(() => { document.querySelector("#status-val").textContent = "开发人员定位修改"; });
  await panel.getByText(/流程已变化/).waitFor();
  assert.equal(await panel.inputValue("#action"), "");
  assert.equal(await panel.locator('#action option[value="21"]').count(), 0);
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#comment"), "回归转移前后两个账号的权限。");
  // The same transition id now has a different screen, even before opening Jira.
  assert.equal(await panel.innerText("#apply"), "按草稿选择流程并填写 Jira");
  const releaseForm = async () => {
    assert.deepEqual(await panel.locator("#draft label:visible").evaluateAll(rows =>
      rows.map(row => row.firstChild.textContent.trim())), ["合入的版本", "合入硬件版本", "正式版本自测结果", "备注"]);
  };
  await releaseForm();
  assert.equal(await panel.inputValue("#releaseTest"), "");
  assert.deepEqual(await panel.locator("#versionOptions option").allTextContents(), ["APP 1.1", "APP 1.10"]);
  await panel.fill("#fixVersions", "APP 1.1");
  await panel.fill("#hardwareVersion", "EB1");
  await panel.fill("#releaseTest", "重新配网通过");
  await panel.selectOption("#action", "51");
  assert.ok(await panel.isHidden("#releaseTest"));
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#hardwareVersion"), "EB1");
  await jira.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", `
      <button id="opsbar-transitions_more">评审中</button>
      <aui-dropdown-menu id="opsbar-transitions_more_drop" hidden>
        <aui-item-link id="action_id_41"><a role="menuitem"
          href="/secure/WorkflowUIDispatcher.jspa?id=88&action=41">Regression Test</a></aui-item-link>
      </aui-dropdown-menu>`);
    const menu = document.querySelector("#opsbar-transitions_more_drop");
    document.querySelector("#opsbar-transitions_more").onclick = () => { menu.hidden = false; };
    menu.querySelector("a").onclick = event => {
      event.preventDefault();
      document.body.insertAdjacentHTML("beforeend", `
        <div id="workflow-transition-41-dialog" class="jira-dialog"><h2>Regression Test</h2><form>
          <input name="id" type="hidden" value="88"><input name="action" type="hidden" value="41">
          <select multiple hidden name="fixVersions"><option value="90">APP 1.10</option><option value="91">APP 1.1</option></select>
          <input id="fixVersions-textarea"><input id="customfield_10140">
          <textarea id="customfield_11417">【正式版本自测结果】OK</textarea>
          <textarea id="comment"></textarea><button type="submit">Regression Test</button>
        </form></div>`);
    };
  });
  await panel.click("#apply");
  await panel.getByText(/已选中「Regression Test」。.*尚未提交/).waitFor();
  await releaseForm();
  assert.equal(await jira.inputValue("[name=fixVersions]"), "91");
  assert.equal(await jira.inputValue("#fixVersions-textarea"), "");
  assert.equal(await jira.inputValue("#customfield_10140"), "EB1");
  assert.equal(await jira.inputValue("#comment"), "回归转移前后两个账号的权限。");
  assert.equal(await jira.inputValue("#customfield_11417"), "【正式版本自测结果】OK");
  assert.match(await panel.innerText("#feedback"), /手动检查 正式版本自测结果/);
  await jira.fill("#customfield_11417", "");
  await panel.fill("#fixVersions", "APP 1.10");
  await panel.fill("#hardwareVersion", "EB2");
  await panel.click("#apply");
  await panel.getByText(/请手动检查 合入的版本、合入硬件版本/).waitFor();
  assert.equal(await jira.inputValue("[name=fixVersions]"), "91");
  assert.equal(await jira.inputValue("#customfield_10140"), "EB1");
  assert.equal(await jira.inputValue("#customfield_11417"), "重新配网通过");
  assert.equal(await jira.evaluate(() => window.submits), 0);
  await jira.evaluate(() => {
    document.querySelector("#workflow-transition-41-dialog").remove();
    document.querySelector("#opsbar-transitions_more_drop").remove();
    document.querySelector("#opsbar-transitions_more").remove();
  });
  await panel.selectOption("#action", "51");
  assert.equal(await panel.innerText("#apply"), "填写已打开的 Jira 表单");
  assert.ok(await panel.isVisible("#analyze"));
  assert.equal(await panel.inputValue("#comment"), "核查权限。");
  await panel.click("#refresh");
  await panel.getByText(/流程已变化/).waitFor();
  assert.equal(calls.length, 2);
  assert.equal(await panel.evaluate(() => sessionStorage.reads), "1");
  moved = false;
  assert.ok(await panel.isHidden("#analyze"));
  await panel.click("#refresh");
  await panel.waitForSelector("#result");
  await panel.selectOption("#action", "21");
  assert.equal(calls.length, 2);
  await panel.click("#analyze");
  await panel.getByText(/分析完成/).waitFor();
  assert.equal(calls.length, 3);
  assert.equal(await panel.evaluate(() => sessionStorage.reads), "2");
  assert.deepEqual(JSON.parse(calls[2].messages[1].content), { ...preview, status: "开发人员定位修改" });
  await panel.click("#setup");
  await panel.click("#forget");
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  assert.equal(calls.length, 3);
  await panel.selectOption("#action", "21");
  await panel.click("#analyze");
  await panel.waitForSelector("#insight");
  assert.ok(!JSON.parse(calls[3].messages[1].content).sourceCode);
  // Older Jira versions may omit hasScreen. Exercise a menu populated on demand
  // and a child select populated asynchronously after changing the parent.
  await jira.evaluate(() => {
    window.opens = 0;
    document.body.insertAdjacentHTML("beforeend", '<button id="opsbar-transitions_more">领域接口人分配</button>');
    document.querySelector("#opsbar-transitions_more").onclick = () => {
      const menu = document.createElement("div");
      menu.className = "aui-dropdown2";
      menu.innerHTML = '<a href="/secure/WorkflowUIDispatcher.jspa?action=41&id=88">Regression Test</a>';
      document.body.append(menu);
      menu.querySelector("a").onclick = event => {
        event.preventDefault();
        window.opens++;
        document.body.insertAdjacentHTML("beforeend", [
          '<div id="workflow-transition-dialog"><h2>Regression Test</h2><form>',
          '<input name="action" type="hidden" value="41"><input name="id" type="hidden" value="88">',
          '<select id="priority"><option>高</option><option>中</option></select>',
          '<select name="customfield_10120"><option value="-1">无</option><option>研发部</option><option>测试部</option></select>',
          '<select name="customfield_10128"><option value="-1">无</option><option>软件</option><option>硬件</option></select>',
          '<select name="customfield_10128:1"><option value="-1">无</option></select>',
          '<select name="customfield_77"><option value="-1">无</option><option>已修复</option><option>重复</option></select>',
          '<select name="customfield_7"><option>无</option><option>App</option></select>',
          '<select name="customfield_7:1"><option>无</option></select>',
          '<input name="customfield_8" type="text">',
          '<select name="customfield_9"><option>无</option><option>是 Yes</option></select>',
          '<select name="customfield_10"><option value="-1">无</option><option>手动</option><option>自动</option></select>',
          '<textarea name="comment"></textarea><button type="submit">提交</button></form></div>'
        ].join(""));
        document.querySelector("[name=customfield_7]").onchange = () => {
          setTimeout(() => document.querySelector('[name="customfield_7:1"]').add(new Option("权限")), 150);
        };
        document.querySelector("[name=customfield_10128]").onchange = event => {
          const child = document.querySelector('[name="customfield_10128:1"]');
          const values = event.target.value === "软件" ? ["网络", "显示"] : ["电源"];
          setTimeout(() => child.replaceChildren(new Option("无", "-1"), ...values.map(v => new Option(v))), 120);
        };
      };
    };
  });
  await panel.selectOption("#action", "41");
  await panel.selectOption("#priority", "中");
  await panel.selectOption("#report", "是");
  assert.equal(await panel.locator("#extraChoices select").count(), 1);
  assert.equal(await panel.inputValue("#regression-department"), "");
  await panel.selectOption("#regression-department", "研发部");
  await panel.selectOption("#regression-category", "硬件");
  await panel.selectOption("#regression-subCategory", "电源");
  await panel.selectOption("#regression-category", "软件");
  assert.equal(await panel.inputValue("#regression-subCategory"), "");
  await panel.selectOption("#regression-subCategory", "网络");
  await panel.selectOption("#regression-closeType", "已修复");
  await panel.selectOption("#parent", "设备");
  await panel.selectOption("#child", "升级");
  await panel.selectOption("#parent", "App");
  assert.equal(await panel.inputValue("#child"), "");
  await panel.selectOption("#child", "权限");
  await panel.selectOption("#customfield_10", "手动");
  await panel.fill("#date", "2026-12-16");
  await panel.fill("#comment", "按草稿回归验证权限转移。");
  if (process.env.PANEL_SCREENSHOT) await panel.locator("#result section").last().screenshot({ path: process.env.PANEL_SCREENSHOT });
  await panel.click("#apply");
  await panel.getByText(/已选中「Regression Test」。.*尚未提交/).waitFor();
  assert.equal(await jira.evaluate(() => window.opens), 1);
  assert.equal(await jira.inputValue("#priority"), "中");
  assert.equal(await jira.inputValue("[name=customfield_7]"), "App");
  assert.equal(await jira.inputValue('[name="customfield_7:1"]'), "权限");
  assert.equal(await jira.inputValue("[name=customfield_8]"), "2026/12/16");
  assert.equal(await jira.inputValue("[name=customfield_9]"), "是 Yes");
  assert.equal(await jira.inputValue("[name=customfield_10]"), "手动");
  assert.equal(await jira.inputValue("[name=customfield_10120]"), "研发部");
  assert.equal(await jira.inputValue("[name=customfield_10128]"), "软件");
  assert.equal(await jira.inputValue('[name="customfield_10128:1"]'), "网络");
  assert.equal(await jira.inputValue("[name=customfield_77]"), "已修复");
  assert.equal(await jira.inputValue("[name=comment]"), "按草稿回归验证权限转移。");
  assert.equal(await jira.evaluate(() => window.submits), 0);
  await panel.selectOption("#action", "21");
  await panel.click("#apply");
  await panel.getByText(/请先关闭其他弹窗/).waitFor();
  assert.equal(await jira.evaluate(() => window.opens), 1);
  await jira.evaluate(() => {
    document.querySelector("#workflow-transition-dialog").remove();
    const dialog = document.createElement("div");
    dialog.id = "workflow-transition-121-dialog";
    dialog.innerHTML = '<h2>Modify Review</h2><form><input name="action" type="hidden" value="121"></form>';
    const form = dialog.querySelector("form");
    const add = (id, label, options, value = "") => {
      const row = document.createElement("div");
      row.className = "field-group";
      row.innerHTML = "<label>" + label + " Required *</label>";
      const el = document.createElement(options ? "select" : "textarea");
      el.name = el.id = "customfield_" + id;
      if (options) {
        el.add(new Option("无", "-1"));
        for (const choice of options) el.add(new Option(choice));
      }
      if (value) el.value = value;
      row.append(el);
      form.append(row);
      return el;
    };
    for (const [id, label, primary, secondary] of [
      [10438, "特性", "IOT", "APP"], [10128, "缺陷分类", "软件问题 SoftwareIssue", "数据业务 Data Service"]
    ]) {
      const parent = add(id, label, [primary]);
      const child = document.createElement("select");
      child.id = child.name = parent.id + ":1";
      parent.after(child);
      parent.onchange = () => setTimeout(() => {
        child.add(new Option("无", "-1"));
        child.add(new Option(secondary));
      }, 120);
    }
    add(10150, "项目阶段", ["TR2-S1", "TR3-S1"], "TR3-S1");
    add(10120, "问题责任部门", ["AI研究院 Al Research"]);
    add(10154, "问题领域", ["软件 SoftWare"]);
    add(10132, "修改模块", ["Fibocom-APP", "Other"]);
    add(11233, "解决方式", ["优化", "修正"]);
    add(10131, "修改内容", null, "【Gerrit地址】：提供全部合入的记录；\n【Merged branch*】: //必填\n【Commit ID*】: //必填");
    add(10136, "波及范围");
    add(10137, "测试建议", null, "【测试步骤】：\n【注意事项】：");
    add(10133, "开发自验结果", null, "【验证步骤】：\n【实测结果】：\n【验证结论】：");
    add(11413, "问题根因", null, "描述产生问题的技术原因");
    add(11414, "问题引入风险", null, "详述风险等级(高，中，低)和风险内容\n低概率/高概率导致XX功能失效/性能降低，xxx时引起xxx失败，影响xx业务。");
    add(11415, "解决方案", null, " (用技术语言对解决方式扩展说明，描述具体的解决方案)\n功能删减：对某功能进行删除或者disable；\n规避：未能达到客户要求，但可确保问题不再发生，或问题发生可快速解决；\n优化：未直接解决问题，通过其他相关功能代码增删改，可达到客户要求；\n修正：问题本身相关代码增删改以达到客户要求；");
    document.body.append(dialog);
  });
  await panel.click("#refresh");
  await panel.waitForSelector("#review:not([hidden])");
  if (process.env.REVIEW_SCREENSHOT) await panel.locator("#result section").last().screenshot({ path: process.env.REVIEW_SCREENSHOT });
  assert.equal(await panel.inputValue("#action"), "121");
  assert.equal(await panel.inputValue("#review-method"), "");
  assert.equal(await panel.inputValue("#review-department"), "");
  assert.equal(await panel.inputValue("#parent"), "");
  await panel.selectOption("#parent", "IOT");
  await panel.selectOption("#child", "APP");
  await panel.selectOption("#review-category", "软件问题 SoftwareIssue");
  await panel.selectOption("#review-subCategory", "数据业务 Data Service");
  await panel.selectOption("#review-method", "优化");
  await panel.selectOption("#review-department", "AI研究院 Al Research");
  await panel.selectOption("#review-domain", "软件 SoftWare");
  await panel.selectOption("#review-module", "Fibocom-APP");
  await panel.click("#apply");
  await panel.getByText(/已选中「Modify Review」。.*尚未提交/).waitFor();
  const readField = id => jira.inputValue('[name="customfield_' + id + '"]');
  for (const [id, expected] of Object.entries({
    10150: "TR3-S1", 10120: "AI研究院 Al Research", 10154: "软件 SoftWare",
    10438: "IOT", "10438:1": "APP", 10128: "软件问题 SoftwareIssue", "10128:1": "数据业务 Data Service",
    10132: "Fibocom-APP", 11233: "优化", 10136: "无", 11414: "中，检查权限缓存。", 11415: "建议方案：刷新权限缓存。"
  })) assert.equal(await readField(id), expected, id);
  assert.match(await readField(10131), /Commit ID.*\n【修改说明】/);
  assert.match(await readField(10137), /重新登录后检查权限/);
  assert.match(await readField(10133), /实测结果】：待填写/);
  assert.match(await readField(11413), /权限缓存/);
  await jira.fill("#customfield_11413", "已核实的原因");
  await jira.fill("#customfield_10136", "影响设备列表");
  await panel.selectOption("#review-method", "修正");
  await panel.click("#apply");
  await panel.getByText(/已选中「Modify Review」。.*尚未提交/).waitFor();
  assert.equal(await readField(11413), "已核实的原因");
  assert.equal(await readField(10136), "影响设备列表");
  assert.equal(await readField(11233), "修正");
  const storedChoices = () => panel.evaluate(() => Object.entries(JSON.parse(localStorage.settings))
    .filter(([key]) => key.startsWith("choices:")).map(([, choices]) => choices));
  assert.deepEqual(await storedChoices(), []);
  assert.equal(await jira.evaluate(() => window.submits), 0);
  await jira.selectOption("#customfield_11233", "优化");
  await jira.selectOption("#customfield_10132", "Other");
  await jira.evaluate(() => {
    const dialog = document.querySelector("#workflow-transition-121-dialog");
    dialog.querySelector("form").requestSubmit();
    dialog.remove();
  });
  await panel.waitForFunction(() => localStorage.settings.includes("choices:"));
  assert.deepEqual(await storedChoices(), [{
    stage: "TR3-S1", department: "AI研究院 Al Research", domain: "软件 SoftWare",
    feature: "IOT", child: "APP", category: "软件问题 SoftwareIssue", subCategory: "数据业务 Data Service",
    module: "Other", method: "优化"
  }]);
  await jira.evaluate(() => {
    history.replaceState({}, "", "/browse/TEST-10");
    document.querySelector("#key-val").textContent = "TEST-10";
  });
  await panel.reload();
  await panel.waitForSelector("#result");
  await panel.selectOption("#action", "121");
  assert.equal(await panel.inputValue("#review-method"), "优化");
  assert.equal(await panel.inputValue("#review-module"), "Other");
  assert.equal(await panel.inputValue("#parent"), "IOT");
  assert.equal(await panel.inputValue("#child"), "APP");
  assert.equal(await panel.inputValue("#review-subCategory"), "数据业务 Data Service");
  assert.equal(await panel.inputValue("#review-cause"), "");
  assert.equal(await panel.inputValue("#review-scope"), "无");
  await panel.click("#reviewFields summary");
  await panel.fill("#review-scope", "影响权限同步");
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#parent"), "");
  assert.equal(calls.length, 4);
  for (const id of ["121", "41", "31"]) {
    await panel.selectOption("#action", id);
    if (id === "41") await panel.selectOption("#priority", "中");
    await panel.click("#analyze");
    await panel.getByText(/分析完成/).waitFor();
    assert.equal(JSON.parse(calls.at(-1).messages[1].content).targetId, id);
    assert.equal(await panel.inputValue("#action"), id);
    assert.equal(await panel.inputValue("#comment"), "当前流程 " + id);
    if (id === "121") {
      assert.equal(await panel.inputValue("#review-method"), "优化");
      assert.equal(await panel.inputValue("#review-scope"), "影响权限同步");
      assert.match(await panel.inputValue("#review-tests"), /重新登录/);
    }
    if (id === "41") {
      assert.equal(await panel.inputValue("#priority"), "中");
      assert.equal(await panel.inputValue("#report"), "是");
    }
  }
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#comment"), "当前流程 41");
  assert.equal(calls.length, 7);
  assert.equal(await jira.evaluate(() => window.submits), 1);
  // The final choices made in Jira win over the panel draft, including a
  // required select with no built-in mapping. Use a real click + submit pair.
  await jira.evaluate(() => document.querySelector(".aui-dropdown2").remove());
  await panel.click("#apply");
  await panel.getByText(/已选中「Regression Test」。.*尚未提交/).waitFor();
  await jira.selectOption("#priority", "中");
  await jira.selectOption("[name=customfield_7]", "App");
  await jira.selectOption('[name="customfield_7:1"]', "权限");
  await jira.selectOption("[name=customfield_10]", "自动");
  await jira.selectOption("[name=customfield_10120]", "测试部");
  await jira.selectOption("[name=customfield_10128]", "软件");
  await jira.selectOption('[name="customfield_10128:1"]', "显示");
  await jira.selectOption("[name=customfield_77]", "重复");
  await jira.click("button[type=submit]");
  await panel.waitForFunction(() => localStorage.settings.includes("customfield_10"));
  assert.equal((await storedChoices()).length, 2);
  await jira.evaluate(() => {
    document.querySelector("#workflow-transition-dialog").remove();
    document.querySelector(".aui-dropdown2").remove();
    history.replaceState({}, "", "/browse/TEST-11");
    document.querySelector("#key-val").textContent = "TEST-11";
  });
  await panel.reload();
  await panel.waitForSelector("#result");
  await panel.selectOption("#action", "41");
  assert.equal(await panel.inputValue("#priority"), "中");
  assert.equal(await panel.inputValue("#report"), "是");
  assert.equal(await panel.inputValue("#parent"), "App");
  assert.equal(await panel.inputValue("#child"), "权限");
  assert.equal(await panel.inputValue("#customfield_10"), "自动");
  assert.equal(await panel.inputValue("#regression-department"), "测试部");
  assert.equal(await panel.inputValue("#regression-category"), "软件");
  assert.equal(await panel.inputValue("#regression-subCategory"), "显示");
  assert.equal(await panel.inputValue("#regression-closeType"), "重复");
  assert.equal(await panel.inputValue("#date"), "2026-12-19");
  assert.equal(await panel.inputValue("#comment"), "");
  await panel.click("#apply");
  await panel.getByText(/已选中「Regression Test」。.*尚未提交/).waitFor();
  assert.equal(await jira.inputValue("#priority"), "中");
  assert.equal(await jira.inputValue('[name="customfield_7:1"]'), "权限");
  assert.equal(await jira.inputValue("[name=customfield_10]"), "自动");
  assert.equal(await jira.inputValue("[name=customfield_10120]"), "测试部");
  assert.equal(await jira.inputValue('[name="customfield_10128:1"]'), "显示");
  assert.equal(await jira.inputValue("[name=customfield_77]"), "重复");
  // Another project's category form can also be discovered by label alone.
  moved = true;
  await jira.evaluate(() => {
    const form = document.querySelector("#workflow-transition-dialog form");
    form.innerHTML = '<input type="hidden" name="action" value="41"><textarea id="comment"></textarea>';
    const add = (title, id, choices) => {
      const row = document.createElement("div");
      row.className = "field-group";
      row.innerHTML = "<label>" + title + "</label>";
      form.append(row);
      return choices.map((items, index) => {
        const select = document.createElement("select");
        select.name = "customfield_" + id + (index ? ":1" : "");
        select.add(new Option("无", "-1"));
        for (const value of items) select.add(new Option(value));
        row.append(select);
        return select;
      });
    };
    add("问题责任部门*", 81, [["研发部", "测试部"]]);
    add("特性", 82, [["App"], ["权限"]]);
    const [category, child] = add("缺陷分类*", 83, [["软件", "硬件"], []]);
    category.onchange = () => setTimeout(() => child.replaceChildren(new Option("无", "-1"),
      new Option(category.value === "软件" ? "显示" : "电源")), 120);
    add("关闭类型*", 84, [["已修复", "重复"]]);
  });
  await panel.click("#refresh");
  await panel.waitForSelector("select#regression-closeType");
  assert.ok(await panel.isHidden("#fixVersions"));
  for (const id of ["priority", "report", "date", "review"]) assert.ok(await panel.isHidden("#" + id));
  assert.equal(await panel.locator("#extraChoices select").count(), 0);
  await panel.selectOption("#regression-category", "硬件");
  await panel.click("#apply");
  await panel.getByText(/已选中「Regression Test」。.*尚未提交/).waitFor();
  await panel.selectOption("#regression-subCategory", "电源");
  await panel.click("#apply");
  await panel.getByText(/已选中「Regression Test」。.*尚未提交/).waitFor();
  assert.equal(await jira.inputValue("[name=customfield_81]"), "测试部");
  assert.equal(await jira.inputValue('[name="customfield_82:1"]'), "权限");
  assert.equal(await jira.inputValue('[name="customfield_83:1"]'), "电源");
  assert.equal(await jira.inputValue("[name=customfield_84]"), "重复");
  assert.equal(await jira.evaluate(() => window.submits), 2);
  // A manually opened form takes precedence over stale REST fields and saved choices.
  moved = false;
  await jira.evaluate(() => document.querySelector("#workflow-transition-dialog").remove());
  await panel.click("#refresh");
  await panel.waitForSelector("#result");
  await panel.selectOption("#action", "41");
  await panel.fill("#comment", "保留我的备注");
  await jira.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="workflow-transition-41-dialog"><h2>Regression Test</h2><form>
      <div class="field-group"><label>合入的版本*</label><input id="fixVersions-textarea"></div>
      <div class="field-group"><label>合入硬件版本</label><input id="hw"></div>
      <div class="field-group"><label>正式版本自测结果*</label><textarea id="result">【正式版本自测结果】OK</textarea></div>
      <textarea id="comment"></textarea>
    </form></div>`));
  await panel.waitForSelector("#releaseTest");
  await releaseForm();
  assert.equal(await panel.inputValue("#comment"), "保留我的备注");
  assert.equal(await panel.inputValue("#hardwareVersion"), "");
  assert.equal(await panel.inputValue("#releaseTest"), "【正式版本自测结果】OK");
  if (process.env.REGRESSION_SCREENSHOT) await panel.locator("#draft").screenshot({ path: process.env.REGRESSION_SCREENSHOT });
  await panel.fill("#fixVersions", "不存在的版本");
  await panel.click("#apply");
  await panel.getByText(/请手动检查 合入的版本/).waitFor();
  assert.doesNotMatch(await panel.innerText("#feedback"), /问题责任部门|缺陷分类|关闭类型|特性|验证方式/);
  assert.equal(await jira.inputValue("#fixVersions-textarea"), "");
  assert.equal(await jira.inputValue("#comment"), "保留我的备注");
  assert.equal(await jira.evaluate(() => window.submits), 2);
  panel.once("dialog", dialog => dialog.accept());
  await panel.click("#setup");
  await panel.click("#clear");
  await panel.waitForSelector("#clear", { state: "hidden" });
  assert.deepEqual(await storedChoices(), []);
  assert.deepEqual(errors, []);
  console.log("PASS: analysis, edits, preview, caching, project scope, dynamic choices, confirmed submissions and clearing history");
} finally {
  await browser.close();
}
