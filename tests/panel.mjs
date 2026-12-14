import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { jiraPage } from "../extension/jira.js";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 380, height: 850 } });
  const jira = await context.newPage();
  const panel = await context.newPage();
  const jiraUrl = "https://jira.example/projects/TEST/issues/TEST-8";
  const calls = [], errors = [];
  panel.on("pageerror", error => errors.push(error));
  jira.on("pageerror", error => errors.push(error));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "https://panel.example") {
      const file = url.pathname.slice(1);
      if (!["panel.html", "panel.css", "panel.js", "ai.js", "jira.js", "project.js"].includes(file)) return route.abort();
      return route.fulfill({
        body: await readFile(new URL("../extension/" + file, import.meta.url)),
        contentType: file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"
      });
    }
    if (url.origin === "https://jira.example") {
      assert.equal(req.method(), "GET");
      if (url.pathname.endsWith("/transitions")) return route.fulfill({ json: { transitions: [
        { id: "21", name: "Analysis And Modify", to: { name: "开发人员定位修改" }, hasScreen: true,
          fields: { priority: { name: "优先级", allowedValues: [{ name: "中" }, { name: "高" }] } } },
        { id: "31", name: "Back", hasScreen: false }
      ] } });
      if (url.pathname.startsWith("/rest/")) return route.fulfill({
        json: { id: "88", key: url.pathname.split("/").pop(), fields: { description: "转移后仍可操作", priority: { name: "中" } } }
      });
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<div id="key-val">TEST-8</div><h1 id="summary-val">权限转移后，原用户仍可操作开关</h1><div id="status-val">领域接口人分配</div><a id="action_id_21" href="/secure/WorkflowUIDispatcher.jspa?id=88&action=21">Analysis And Modify</a>' });
    }
    if (url.href === "https://model.example/v1/chat/completions") {
      calls.push(req.postDataJSON());
      assert.equal(req.headers().authorization, "Bearer mock-key");
      return route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { choices: [{ message: { content: JSON.stringify({
          analysis: "旧用户仍可操作开关，可能是权限缓存未刷新。", id: "21", days: 2, report: "是",
          priority: "高", reason: "缺陷可复现，尚未修复。", comment: "核对转移后的权限。"
        }) } }] }
      });
    }
    return route.abort();
  });
  await jira.goto(jiraUrl);
  await jira.evaluate(() => {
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
      storage: { local: {
        get: async () => JSON.parse(localStorage.getItem("settings") || "{}"),
        set: async data => localStorage.setItem("settings", JSON.stringify(data))
      } }
    });
  }, jiraUrl);
  panel.setDefaultTimeout(6000);
  await panel.goto("https://panel.example/panel.html");
  await panel.fill("#jira", "https://jira.example");
  await panel.fill("#endpoint", "https://model.example/v1");
  await panel.fill("#key", "mock-key");
  await panel.fill("#model", "test");
  await panel.check("#auto");
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  assert.equal(await panel.innerText("#summary"), "权限转移后，原用户仍可操作开关");
  assert.equal(await panel.inputValue("#action"), "21");
  assert.equal(calls.length, 1);
  assert.ok(!JSON.stringify(calls).includes("mock-key"));
  if (process.env.PANEL_SCREENSHOT) await panel.screenshot({ path: process.env.PANEL_SCREENSHOT });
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
  assert.match(await jira.inputValue("#due"), /^\d{4}\/\d{2}\/\d{2}$/);
  assert.equal(await jira.frameLocator("iframe").locator("body").innerText(), "核对转移后的权限。");
  await jira.fill("#due", "2027/01/01");
  await panel.fill("#comment", "替换尝试");
  await panel.click("#apply");
  await panel.getByText(/请手动检查/).waitFor();
  assert.equal(await jira.inputValue("#due"), "2027/01/01");
  assert.equal(await jira.inputValue("#comment"), "核对转移后的权限。");
  assert.equal(await jira.evaluate(() => window.submits), 0);
  await jira.evaluate(() => {
    document.querySelector(".jira-dialog").remove();
    history.replaceState({}, "", "/browse/TEST-9");
    document.querySelector("#key-val").textContent = "TEST-9";
    document.querySelector("h1").textContent = "新问题";
  });
  await panel.getByText("TEST-9").waitFor();
  await panel.waitForSelector("#result");
  assert.equal(calls.length, 2);
  await jira.evaluate(() => { document.querySelector("h1").textContent = "Owner 权限异常"; });
  await panel.click("#setup");
  await panel.click("#choose");
  await panel.fill("#projectPath", "../private");
  await panel.click("[type=submit]");
  await panel.getByText(/请输入项目内的相对子路径/).waitFor();
  await panel.fill("#projectPath", "src");
  await panel.click("[type=submit]");
  await panel.waitForSelector("#snippets summary");
  assert.equal(await panel.innerText("#projectName"), "Demo/src");
  assert.equal(await panel.innerText("#mode"), "手动分析");
  assert.equal(calls.length, 2);
  const preview = JSON.parse(await panel.textContent("#preview"));
  assert.deepEqual(preview.sourceCode, [{ path: "src/Owner.kt", startLine: 1, code: "fun isOwner() = role == OWNER" }]);
  await panel.click("#analyze");
  await panel.waitForSelector("#result");
  assert.deepEqual(JSON.parse(calls[2].messages[1].content), preview);
  await panel.click("#setup");
  await panel.check("#autoCode");
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  await panel.reload();
  await panel.waitForSelector("#result");
  assert.equal(calls.length, 5);
  assert.deepEqual(JSON.parse(calls[4].messages[1].content), preview);
  await panel.click("#setup");
  await panel.click("#forget");
  await panel.click("[type=submit]");
  await panel.waitForSelector("#result");
  assert.ok(!JSON.parse(calls[5].messages[1].content).sourceCode);
  assert.deepEqual(errors, []);
  console.log("PASS: issue switch, form fill, project selection, scope, preview, opt-in, persistence and removal");
} finally {
  await browser.close();
}
