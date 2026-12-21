import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { jiraPage } from "../extension/jira.js";
import { tuyaPage } from "../extension/tuya.js";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 380, height: 850 }, timezoneId: "Asia/Shanghai" });
  const jira = await context.newPage();
  const panel = await context.newPage();
  const jiraUrl = "https://jira.example/projects/TEST/issues/TEST-8";
  const calls = [], errors = [];
  const tuyaTabs = new Map();
  const polygon = Buffer.from("0101000001a282d03af30201154643323133333035333635303235343138303339300102010412adb02647ecee6412adb02647ecfa6212ada28447ecfa6212ada28e47ecee64", "hex").toString("base64");
  const circle = Buffer.from(JSON.stringify({ operation: 1, created_at_ms: 100, fence_count: 1, default_policy: 2,
    fences: [{ fence_id: "test", enabled: true, inside_policy: 1, shape: 0, center: { lat_e7: 313372000, lon_e7: 1206705000 }, radius_mm: 20000 }]
  })).toString("base64");
  let baiduShapes;
  let nextTabId = 2;
  let moved = false;
  panel.on("pageerror", error => errors.push(error));
  jira.on("pageerror", error => errors.push(error));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "https://panel.example") {
      const file = url.pathname.slice(1);
      if (file === "icons/briefcase.svg" || file === "icons/32.png") {
        return route.fulfill({ path: fileURLToPath(new URL("../extension/" + file, import.meta.url)) });
      }
      if (!["panel.html", "panel.css", "panel.js", "ai.js", "jira.js", "tuya.js", "log-export.js", "project.js", "analysis-cache.js", "review.js", "choices.js",
        "tuya-sn.js", "sn-import.js", "baidu-map.js", "fence.js", "fence-map.js", "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css"].includes(file)) return route.abort();
      return route.fulfill({
        body: await readFile(new URL("../extension/" + file, import.meta.url)),
        contentType: file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"
      });
    }
    if (url.hostname === "platform.tuya.com" || url.hostname.endsWith(".platform.tuya.com")) {
      if (url.pathname === "/device/device") {
        if (url.hostname === "platform.tuya.com" && !url.searchParams.has("switched")) {
          return route.fulfill({ contentType: "text/html", body: '<script>setTimeout(() => location.replace("https://us.platform.tuya.com/device/device"), 50)</script>' });
        }
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html><body>
            <div class="ant-select region-select"><div class="ant-select-selector"></div></div>
            <div class="ant-select-dropdown" hidden><div class="ant-select-item-option">中国数据中心</div></div>
            <input placeholder="固件版本">
            <form>
            <div class="ant-input-affix-wrapper ant-dropdown-trigger">
              <span class="ant-input-prefix">设备ID：</span>
              <input id="device-search" placeholder="请输入">
            </div>
            <button id="search-btn" type="button">搜索</button>
            </form>
            <table><thead><tr><th>设备名称/ID</th><th>设备状态</th><th>生产UUID</th><th>操作</th></tr></thead>
              <tbody><tr class="ant-table-measure-row"><td></td><td></td><td></td><td></td></tr>
                <tr><td><div>tracker</div><div>old-device</div></td><td>未绑定|在线</td><td class="uuid-cell">uuid****0000</td>
                  <td><a onclick="window.detailClicks.push('wrong')">详情</a></td></tr>
                <tr id="active-device"><td><div>tracker</div><div>dev-A12</div></td><td>已绑定|离线</td><td class="uuid-cell">uuid****0000</td>
                  <td><a href="/device/log/?deviceId=dev-A12">日志</a><a id="details">详情</a></td></tr>
              </tbody>
            </table>
            <div class="ant-drawer ant-drawer-open" hidden><ul>
              <li><label>设备ID</label><span id="detail-id">old-device</span></li>
              <li><label>绑定用户</label><span id="detail-user">previous</span></li>
              <li><label>绑定APP</label><span id="detail-app">previous</span></li>
            </ul></div>
            <div id="search-popover" class="ant-popover ant-popover-hidden">
              <label class="ant-radio-wrapper"><input type="radio" name="qtype" checked><span>设备ID</span></label>
              <label class="ant-radio-wrapper"><input type="radio" name="qtype"><span>设备名称</span></label>
              <label class="ant-radio-wrapper"><input type="radio" name="qtype"><span>生产UUID</span></label>
              <label class="ant-radio-wrapper"><input type="radio" name="qtype"><span>产品ID</span></label>
            </div>
            <script>
              window.deviceSearchLog = [];
              window.detailClicks = [];
              document.querySelector("#details").onclick = () => {
                window.detailClicks.push("dev-A12");
                document.querySelector(".ant-drawer").hidden = false;
                setTimeout(() => {
                  document.querySelector("#detail-id").textContent = "dev-A12";
                  document.querySelector("#detail-user").textContent = "test-user@example.invalid";
                  document.querySelector("#detail-app").textContent = "Test App";
                  setTimeout(() => {
                    document.querySelector(".ant-drawer ul").insertAdjacentHTML("beforeend",
                      '<li><label>围栏信息</label><span>-</span></li>' +
                      '<li><label>围栏2数据</label><span>${polygon}</span></li>' +
                      '<li><label>围栏3信息</label><span>0102000001a282d03af3</span></li>' +
                      '<li><label>围栏4信息</label><span>old</span></li>' +
                      '<li><label>围栏5信息</label><span>old</span></li>' +
                      '<li><label>围栏1信息</label><span>${circle}</span></li>');
                  }, 300);
                }, 350);
              };
              const selector = document.querySelector(".ant-select-selector");
              selector.textContent = location.hostname === "platform.tuya.com" ? "中国数据中心" :
                location.hostname === "us.platform.tuya.com" ? "美西数据中心" : "中欧数据中心";
              selector.onmousedown = () => document.querySelector(".ant-select-dropdown").hidden = false;
              document.querySelector(".ant-select-item-option").onclick = () => {
                setTimeout(() => location.href = "https://platform.tuya.com/device/device?switched=1", 200);
              };
              const input = document.querySelector("#device-search");
              const prefix = document.querySelector(".ant-input-prefix");
              const pop = document.querySelector("#search-popover");
              input.addEventListener("click", () => pop.classList.remove("ant-popover-hidden"));
              for (const label of pop.querySelectorAll("label")) {
                label.addEventListener("click", () => { prefix.textContent = label.innerText.trim() + "："; });
              }
              let committed = "", pointerDown = false, attempts = 0;
              input.onblur = () => setTimeout(() => { committed = input.value; }, 300);
              document.querySelector("#search-btn").onmousedown = () => { pointerDown = true; };
              document.querySelector("#search-btn").addEventListener("click", () => {
                if (!pointerDown || !committed) return;
                if (++attempts === 1 && location.hostname === "us.platform.tuya.com") return;
                window.deviceSearchLog.push({ host: location.hostname, prefix: prefix.textContent.trim(), value: committed });
                document.querySelector("table").classList.add("ant-spin-spinning");
                setTimeout(() => {
                  if (prefix.textContent === "设备ID：") {
                    document.querySelector("tbody tr:not(.ant-table-measure-row)").remove();
                  }
                  if (location.hostname === "us.platform.tuya.com") document.querySelector("#active-device").remove();
                  if (location.hostname === "platform.tuya.com") document.querySelector("#active-device td:last-child").replaceChildren();
                  for (const cell of document.querySelectorAll(".uuid-cell")) cell.textContent = "uuid****" + committed.slice(-4);
                  document.querySelector("table").classList.remove("ant-spin-spinning");
                }, 250);
              });
            </script>
          </body></html>`
        });
      }
      if (url.pathname === "/device/log") {
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html><body>
            <input placeholder="产品 ID">
            <div class="ant-form-item"><label>设备 ID：</label><span><input id="log-target" placeholder="请输入"></span></div>
            <div class="ant-picker ant-picker-range">
              <span class="ant-picker-input"><input placeholder="开始日期" value="2026-12-12  23:58:30"></span>
              <span class="ant-picker-input"><input placeholder="结束日期" value="2026-12-18  23:58:30"></span>
            </div>
            <div class="ant-picker-dropdown" hidden><div class="ant-picker-ok"><button>确定</button></div></div>
            <button id="log-search-btn" type="button">搜索</button>
            <div class="ant-table ant-table-fixed-header" hidden>
              <table><thead><tr><th></th><th>序号</th><th>时间(GMT+8)</th><th>事件详情</th><th></th></tr></thead></table>
              <table><tbody></tbody></table>
            </div>
            <div class="DeviceLog_pagination__test"><button class="Pagination_next-btn__test" disabled>→</button></div>
            <script>
              window.logSearchLog = [];
              const table = document.querySelector(".ant-table");
              const next = document.querySelector(".Pagination_next-btn__test");
              function displayPage(page) {
                table.hidden = false;
                table.classList.add("ant-spin-spinning");
                setTimeout(() => {
                  const rows = ['<tr class="ant-table-measure-row"><td></td></tr>'];
                  for (let n = 1 + 20 * page; n <= Math.min(20 * (page + 1), 42); n++) {
                    rows.push('<tr class="ant-table-row"><td></td><td>' + n + '</td><td>2026-12-18 23:58:00.123</td><td>消息,第' + n + '条</td></tr>');
                  }
                  table.querySelector("tbody").innerHTML = rows.join("");
                  next.disabled = page === 2;
                  next.onclick = () => displayPage(page + 1);
                  table.classList.remove("ant-spin-spinning");
                }, page === 1 ? 700 : 100);
              }
              const fields = [...document.querySelectorAll(".ant-picker-input input")];
              const popup = document.querySelector(".ant-picker-dropdown");
              const committed = fields.map(input => input.value);
              let active = 0;
              function activate(index) {
                active = index;
                popup.hidden = false;
                fields.forEach((input, i) => input.parentElement.classList.toggle("ant-picker-input-active", i === active));
                fields[active].focus();
              }
              fields.forEach((input, i) => input.onclick = () => activate(i));
              document.querySelector(".ant-picker-ok button").onclick = () => {
                const value = fields[active].value;
                if (value.length === 20 && value.slice(10, 12) === "  ") committed[active] = value;
                fields[active].value = committed[active];
                if (active === 0) activate(1);
                else popup.hidden = true;
              };
              document.querySelector("#log-search-btn").addEventListener("click", () => {
                window.logSearchLog.push({ host: location.hostname, range: [...committed], deviceId: document.querySelector("#log-target").value });
                if (document.querySelector("#log-target").value === "missing+id&1") {
                  setTimeout(() => {
                    const notice = document.createElement("div");
                    notice.className = "ant-message-error";
                    notice.textContent = "未查询到该设备";
                    document.body.append(notice);
                  }, 500);
                  return;
                }
                displayPage(0);
              });
            </script>
          </body></html>`
        });
      }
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
  await panel.exposeFunction("invoke", (tabId, args) => {
    if (tabId === 900) { baiduShapes = args; return true; }
    if (tabId === 1) return jira.evaluate(jiraPage, args);
    const page = tuyaTabs.get(tabId);
    if (!page) throw new Error("Tab not found");
    return page.evaluate(tuyaPage, args);
  });
  await panel.exposeFunction("openTab", async url => {
    if (url === "https://map.baidu.com/") return { id: 900, url };
    const id = nextTabId++;
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error));
    tuyaTabs.set(id, page);
    await page.goto(url);
    return { id, url: page.url(), status: "complete" };
  });
  await panel.exposeFunction("updateTab", async (tabId, url) => {
    await tuyaTabs.get(tabId).goto(url);
  });
  await panel.exposeFunction("getTab", async tabId => {
    if (tabId === 900) return { id: 900, url: "https://map.baidu.com/" };
    if (tabId === 1) return { id: 1, url: jira.url(), status: "complete" };
    const page = tuyaTabs.get(tabId);
    if (!page || page.isClosed()) throw new Error("Tab closed");
    return { id: tabId, url: page.url(), status: "complete" };
  });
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
      permissions: { contains: async () => true, request: async () => true, getAll: async () => ({ origins: [] }), remove: async () => true },
      tabs: {
        query: async () => [{ id: 1, url }],
        create: async ({ url: targetUrl }) => window.openTab(targetUrl),
        update: async (tabId, { url }) => window.updateTab(tabId, url),
        get: async tabId => window.getTab(tabId),
        onActivated: { addListener() {} }
      },
      scripting: { executeScript: async ({ target, args }) => [{ result: await window.invoke(target.tabId, args[0]) }] },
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
  assert.equal(await panel.getAttribute("#tab-jira", "aria-selected"), "true");
  assert.ok(await panel.isVisible("#jiraView"));
  assert.ok(await panel.isHidden("#tuyaView"));
  await panel.click("#tab-tuya");
  assert.ok(await panel.isVisible("#tuyaView"));
  assert.ok(await panel.isHidden("#jiraView"));
  assert.ok(await panel.isVisible("#setup"));
  assert.ok(await panel.isHidden("#tuyaLogView"));
  await panel.click("#fenceManual");
  await panel.click("#fenceExample");
  await panel.click("#fenceParse");
  await panel.waitForSelector("#fenceMap .leaflet-overlay-pane path");
  assert.match(await panel.innerText("#fenceList"), /安全区 · 4 个顶点 · JSON/);
  assert.equal(JSON.parse(await panel.textContent("#fenceJson")).fences[0].vertices.length, 4);
  if (process.env.MANUAL_PREVIEW) await panel.locator("#fenceView").screenshot({ path: process.env.MANUAL_PREVIEW });
  await panel.fill("#fenceRaw", polygon);
  assert.ok(await panel.isHidden("#fenceMap"));
  await panel.click("#fenceParse");
  assert.match(await panel.innerText("#fenceList"), /禁区 · 4 个顶点 · 二进制/);
  await panel.fill("#fenceRaw", "bad!");
  await panel.click("#fenceParse");
  assert.match(await panel.innerText("#fenceNotice"), /无效/);
  await panel.click("#fenceClear");
  assert.equal(await panel.inputValue("#fenceRaw"), "");
  assert.equal(await panel.textContent("#fenceJson"), "");
  assert.equal(tuyaTabs.size, 0);
  await panel.click("#fenceDevice");
  await panel.click("#setup");
  assert.ok(await panel.isVisible("#tuyaSettings"));
  assert.ok(await panel.isHidden("#tuyaView"));
  await panel.click("#settings-jira");
  assert.ok(await panel.isVisible("#jira"));
  await panel.click("#settings-tuya");
  const upload = async file => {
    const chooser = panel.waitForEvent("filechooser");
    await panel.click("#updateSnTable");
    await (await chooser).setFiles(file);
  };
  if (process.env.SN_XLSX) {
    panel.once("dialog", dialog => dialog.accept());
    await upload(process.env.SN_XLSX);
    await panel.getByText("本地表 · 170 条").waitFor();
    const { uuidBySn } = await import("../extension/tuya-sn.js");
    assert.deepEqual(await panel.evaluate(() => JSON.parse(localStorage.settings).snTable), [...uuidBySn]);
  }
  const fixture = execFileSync("python3", ["-c", `
import sys, zipfile
with zipfile.ZipFile(sys.stdout.buffer, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("xl/workbook.xml", '<workbook xmlns:r="urn:r"><sheets><sheet r:id="r1"/></sheets></workbook>')
    z.writestr("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="r1" Target="/xl/worksheets/sheet2.xml"/></Relationships>')
    z.writestr("xl/worksheets/sheet2.xml", """<worksheet><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>uuid</t></is></c><c r="B1" t="inlineStr"><is><t>SN</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>uuid-new</t></is></c><c r="B2" t="inlineStr"><is><t>SN-new</t></is></c></row>
    </sheetData></worksheet>""")
`]);
  panel.once("dialog", dialog => dialog.accept());
  await upload({ name: "test.xlsx", mimeType: "application/octet-stream", buffer: fixture });
  await panel.getByText("本地表 · 1 条", { exact: true }).waitFor();
  await upload({ name: "bad.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("invalid") });
  await panel.getByText(/更新失败，已保留原表/).waitFor();
  await panel.reload();
  await panel.fill("#tuyaSn", "sn-new");
  assert.equal(await panel.inputValue("#tuyaUuid"), "uuid-new");
  await panel.click("#setup");
  panel.once("dialog", dialog => dialog.accept());
  await panel.click("#resetSnTable");
  await panel.getByText("内置表 · 170 条").waitFor();
  assert.equal(await panel.inputValue("#tuyaUuid"), "");
  await panel.selectOption("#prefDeviceCenter", "WE");
  await panel.selectOption("#prefLogCenter", "SG");
  await panel.selectOption("#prefLogRange", "1h");
  await panel.click("#tuyaSettings [type=submit]");
  assert.equal(await panel.inputValue("#tuyaDataCenter"), "WE");
  assert.equal(await panel.inputValue("#tuyaLogDataCenter"), "SG");
  await panel.selectOption("#tuyaDataCenter", "EU");
  await panel.click("#tuya-log");
  assert.ok(await panel.isHidden("#tuyaDeviceView"));
  assert.equal(await panel.inputValue("#tuyaLogDataCenter"), "EU");
  assert.equal(await panel.evaluate(() => JSON.parse(localStorage.settings).tuya.logCenter), "EU");
  assert.equal(await panel.getAttribute('#tuyaTimeRanges [data-range="1h"]', "aria-pressed"), "true");
  await panel.selectOption("#tuyaLogDataCenter", "US");
  await panel.click('#tuyaTimeRanges button[data-range="7d"]');
  await panel.reload();
  assert.equal(await panel.getAttribute("#tab-tuya", "aria-selected"), "true");
  assert.ok(await panel.isVisible("#tuyaLogView"));
  assert.equal(await panel.inputValue("#tuyaLogDataCenter"), "US");
  for (const [width, tab] of [[380, "tuya-log"], [300, "tuya-device"]]) {
    await panel.setViewportSize({ width, height: 410 });
    await panel.click("#" + tab);
    const pinned = await panel.evaluate(() => {
      const main = document.querySelector("main");
      const buttons = [...document.querySelectorAll("#tuyaView > .subnav button")];
      const top = buttons[0].getBoundingClientRect().top;
      main.scrollTop = main.scrollHeight;
      return main.scrollTop > 0 && buttons.every(button => {
        const rect = button.getBoundingClientRect();
        return rect.top === top && document.elementFromPoint(rect.left + 8, top + 10) === button;
      });
    });
    assert.ok(pinned, tab + " stays visible and clickable while scrolling");
  }
  await panel.click("#tuya-log");
  await panel.setViewportSize({ width: 300, height: 600 });
  assert.ok(await panel.evaluate(() => document.querySelector("main").scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth));
  await panel.setViewportSize({ width: 380, height: 850 });
  await panel.fill("#tuyaDeviceId", "old-input");
  await panel.click("#tuya-device");
  assert.equal(await panel.inputValue("#tuyaDataCenter"), "EU");
  const snOptions = panel.locator("#tuyaSnOptions [role=option]");
  await panel.click("#tuyaSn");
  assert.equal(await snOptions.count(), 170);
  await snOptions.first().click();
  assert.equal(await panel.inputValue("#tuyaUuid"), "uuid82444486ebeab4a1");
  assert.ok(await panel.isHidden("#tuyaSnOptions"));
  await panel.click("#tuyaSn");
  assert.equal(await snOptions.count(), 170);
  assert.equal(await panel.inputValue("#tuyaSn"), "GK01046B9NA0001P01");
  await snOptions.nth(1).click();
  assert.equal(await panel.inputValue("#tuyaUuid"), "uuid28b472ced6c95c48");
  await panel.fill("#tuyaSn", "0170");
  assert.equal(await snOptions.count(), 1);
  await panel.press("#tuyaSn", "ArrowDown");
  await panel.press("#tuyaSn", "Enter");
  assert.equal(await panel.inputValue("#tuyaSn"), "GK01046B9NA0170P01");
  await panel.fill("#tuyaSn", " gk01046b9na0170p01 ");
  assert.equal(await panel.inputValue("#tuyaUuid"), "uuida040cf2d50d8f78d");
  await panel.fill("#tuyaSn", "GK01046B9NA0171P01");
  assert.equal(await panel.inputValue("#tuyaUuid"), "");
  assert.match(await panel.textContent("#tuyaDeviceStatus"), /未匹配/);
  await panel.fill("#tuyaUuid", "uuideaf862b16bc7bd8d");
  assert.equal(await panel.inputValue("#tuyaSn"), "");
  await panel.click("#tuyaDeviceSearch");
  await panel.getByText(/已打开「中欧数据中心」，已按生产UUID「uuideaf862b16bc7bd8d」搜索/).waitFor({ timeout: 15000 });
  assert.deepEqual(await tuyaTabs.get(2).evaluate(() => window.deviceSearchLog), [
    { host: "eu.platform.tuya.com", prefix: "生产UUID：", value: "uuideaf862b16bc7bd8d" }
  ]);
  assert.deepEqual(await tuyaTabs.get(2).evaluate(() => window.detailClicks), ["dev-A12"]);
  assert.deepEqual(await panel.locator("#tuyaBinding dd").allTextContents(), ["dev-A12", "test-user@example.invalid", "Test App"]);
  await panel.waitForSelector("#fenceMap .leaflet-overlay-pane path");
  assert.equal(await panel.locator("#fenceMap .leaflet-overlay-pane path").count(), 2);
  assert.ok(await panel.locator("#fenceMap .leaflet-overlay-pane path").evaluateAll(paths => paths.every(path => path.getBoundingClientRect().width > 10)));
  assert.match(await panel.innerText("#fenceList"), /安全区 · 半径 20 m · JSON/);
  assert.match(await panel.innerText("#fenceList"), /禁区 · 4 个顶点 · 二进制/);
  if (process.env.FENCE_PREVIEW) await panel.locator("#fenceView").screenshot({ path: process.env.FENCE_PREVIEW });
  await panel.click("#fenceList button:first-child");
  await panel.click("#fenceFit");
  assert.equal(baiduShapes, undefined);
  await panel.click("#fenceBaidu");
  await panel.getByText(/已在百度地图绘制围栏/).waitFor();
  assert.deepEqual(baiduShapes.map(shape => shape.points.length), [96, 4]);
  assert.deepEqual(Object.keys(baiduShapes[0]).sort(), ["color", "points"]);
  assert.doesNotMatch(await panel.evaluate(() => localStorage.settings), /dev-A12|test-user|Test App/);
  await panel.click("#tuya-log");
  assert.equal(await panel.inputValue("#tuyaDeviceId"), "dev-A12");
  assert.match(await panel.innerText("#tuyaLogSource"), /中欧数据中心/);
  assert.equal(await panel.inputValue("#tuyaLogDataCenter"), "US");
  await panel.press("#tuyaDeviceId", "Enter");
  await panel.getByText(/已打开「美西数据中心」，已填入设备 ID，已按「近 7 天」搜索日志/).waitFor();
  assert.deepEqual(await tuyaTabs.get(3).evaluate(() => window.logSearchLog), [
    { host: "us.platform.tuya.com", range: ["2026-12-11  23:59:00", "2026-12-18  23:59:00"], deviceId: "dev-A12" }
  ]);
  assert.doesNotMatch(await panel.evaluate(() => localStorage.settings), /dev-A12/);
  await panel.click("#tuya-device");
  for (const [center, label, id, host] of [["US", "美西", 4, "us.platform.tuya.com"], ["CN", "中国", 5, "platform.tuya.com"]]) {
    await panel.selectOption("#tuyaDataCenter", center);
    assert.equal(await panel.inputValue("#tuyaLogDataCenter"), center);
    assert.ok(await panel.isHidden("#tuyaBinding"));
    assert.ok(await panel.isHidden("#fenceMap"));
    assert.equal(await panel.locator("#fenceMap path").count(), 0);
    assert.equal(await panel.inputValue("#tuyaDeviceId"), "");
    await panel.click("#tuyaDeviceSearch");
    await panel.getByText("已打开「" + label + "数据中心」，已按生产UUID「uuideaf862b16bc7bd8d」搜索。").waitFor({ timeout: 10000 });
    assert.deepEqual(await tuyaTabs.get(id).evaluate(() => window.deviceSearchLog), [
      { host, prefix: "生产UUID：", value: "uuideaf862b16bc7bd8d" }
    ]);
    assert.deepEqual(await tuyaTabs.get(id).evaluate(() => window.detailClicks), []);
    if (center === "US") {
      assert.match(await panel.innerText("#tuyaDeviceStatus"), /没有已绑定设备/);
      assert.equal(await panel.inputValue("#tuyaDeviceId"), "");
    } else {
      assert.match(await panel.innerText("#tuyaDeviceStatus"), /未读全绑定信息/);
      assert.equal(await panel.inputValue("#tuyaDeviceId"), "dev-A12");
      assert.equal(await panel.innerText("#tuyaBoundUser"), "未读取到");
    }
  }
  await panel.selectOption("#tuyaSearchType", "deviceId");
  assert.ok(await panel.isHidden("#tuyaSn"));
  assert.equal(await panel.inputValue("#tuyaUuid"), "");
  assert.ok(await panel.isHidden("#tuyaBinding"));
  assert.equal(await panel.inputValue("#tuyaDeviceId"), "");
  await panel.click("#tuyaDeviceSearch");
  assert.match(await panel.innerText("#tuyaDeviceStatus"), /请输入设备 ID/);
  await panel.selectOption("#tuyaDataCenter", "EU");
  await panel.fill("#tuyaUuid", "  dev-A12  ");
  await panel.press("#tuyaUuid", "Enter");
  await panel.getByText(/已按设备 ID「dev-A12」搜索/).waitFor({ timeout: 15000 });
  assert.deepEqual(await tuyaTabs.get(6).evaluate(() => window.deviceSearchLog), [
    { host: "eu.platform.tuya.com", prefix: "设备ID：", value: "dev-A12" }
  ]);
  assert.deepEqual(await tuyaTabs.get(6).evaluate(() => window.detailClicks), ["dev-A12"]);
  assert.equal(await panel.innerText("#tuyaBoundUser"), "test-user@example.invalid");
  assert.equal(await panel.locator("#fenceList button").count(), 2);
  await panel.click("#tuya-log");
  assert.equal(await panel.inputValue("#tuyaDeviceId"), "dev-A12");
  await panel.fill("#tuyaDeviceId", "  dev-A12  ");
  assert.ok(await panel.isHidden("#tuyaLogSource"));
  await panel.click("#tuya-device");
  await panel.selectOption("#tuyaSearchType", "uuid");
  await panel.fill("#tuyaUuid", "new-uuid");
  assert.ok(await panel.isHidden("#tuyaBinding"));
  assert.equal(await panel.inputValue("#tuyaDeviceId"), "  dev-A12  ");
  await panel.click("#tuya-log");
  await panel.selectOption("#tuyaLogDataCenter", "US");
  assert.equal(await panel.inputValue("#tuyaDataCenter"), "EU");
  const downloadPromise = panel.waitForEvent("download", { timeout: 15000 });
  await panel.click("#tuyaLogDownload");
  const csv = await downloadPromise;
  assert.equal(csv.suggestedFilename(), "tuya_US_dev-A12_20261211_235900_20261218_235900.csv");
  const lines = (await readFile(await csv.path(), "utf8")).trim().split("\r\n");
  assert.equal(lines.length, 43);
  assert.equal(lines[0], '"数据中心","设备 ID","序号","时间(GMT+8)","事件详情"');
  assert.equal(lines[42], '"美西数据中心","dev-A12","42","2026-12-18 23:58:00.123","消息,第42条"');
  await panel.getByText(/已合并 3 页、42 条日志/).waitFor();
  await panel.click("#tuyaLogDownload");
  await panel.getByText(/已读取 1 页/).waitFor();
  await panel.click("#tuyaLogCancel");
  await panel.getByText(/已取消下载/).waitFor();
  assert.ok(await panel.isEnabled("#tuyaLogDownload"));
  const fallbackTab = nextTabId;
  await panel.fill("#tuyaDeviceId", " missing+id&1 ");
  await panel.click("#tuyaLogSearch");
  await panel.getByText(/已改用设备 ID 直达「美西数据中心」日志页/).waitFor({ timeout: 12000 });
  assert.equal(nextTabId, fallbackTab + 1);
  assert.equal(tuyaTabs.get(fallbackTab).url(), "https://us.platform.tuya.com/device/log?deviceId=missing%2Bid%261");
  await Promise.all([...tuyaTabs.values()].map(page => page.close()));
  await panel.click("#tab-jira");
  assert.equal(await panel.getAttribute("#tab-jira", "aria-selected"), "true");
  await panel.click("#connectJira");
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
  await panel.getByText("TEST-9", { exact: true }).waitFor({ timeout: 15000 });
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
  await panel.click("#setup");
  await panel.click("#settings-tuya");
  await panel.click("#setup");
  assert.equal(await panel.inputValue("#comment"), "我的定位草稿");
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
  assert.equal(await panel.evaluate(() => JSON.parse(localStorage.settings).tuya.logCenter), "US");
  assert.deepEqual(errors, []);
  console.log("PASS: shared settings, TUYA device and log searches, Jira analysis, edits, preview, caching, project scope, dynamic choices, confirmed submissions and clearing history");
} finally {
  await browser.close();
}
