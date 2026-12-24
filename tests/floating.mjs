import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const path = fileURLToPath(new URL("../extension", import.meta.url));
const context = await chromium.launchPersistentContext("", {
  channel: process.env.TEST_BROWSER || "chromium", headless: true,
  viewport: { width: 1100, height: 800 },
  args: ["--screen-info={1600x1000}", "--disable-extensions-except=" + path, "--load-extension=" + path]
});
try {
  context.setDefaultTimeout(7000);
  await context.route(/^https:\/\/(demo\.example|jira\.example|platform\.tuya\.com)\//, route => route.fulfill({
    contentType: "text/html", body: "<!doctype html><body>Test page</body>"
  }));
  const page = context.pages()[0];
  const host = page.locator("html > div").last();
  async function assertNoBall() {
    await page.waitForTimeout(600);
    assert.equal(await host.count(), 0);
  }
  await page.goto("https://jira.example/browse/TEST-1");
  await assertNoBall();
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  await worker.evaluate(() => chrome.storage.local.set({ connection: {
    jira: "https://jira.example", endpoint: "https://ai.example/v1/chat/completions", model: "test", key: "test"
  } }));
  await host.waitFor();
  await page.goto("https://demo.example/");
  await assertNoBall();
  await page.goto("https://jira.example/browse/TEST-1");
  await host.waitFor();
  if (process.env.BALL_PREVIEW) await host.screenshot({ path: process.env.BALL_PREVIEW });
  assert.equal((await host.boundingBox()).x, 10);
  await host.hover();
  await page.mouse.down();
  await page.mouse.move(980, 269, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(() => document.documentElement.lastElementChild.getBoundingClientRect().left === 1046);
  assert.equal(context.pages().length, 1);
  async function shortcut(index) {
    await host.hover();
    const { x, y } = await host.boundingBox();
    const direction = y + 152 > 800 ? -1 : 1;
    const center = y + 22 + direction * (51 + index * 50);
    await page.mouse.move(x + 22, center, { steps: 8 });
    await page.mouse.click(x + 22, center);
  }
  async function preview(name) {
    if (!process.env.MENU_PREVIEW) return;
    await host.hover();
    const { x, y } = await host.boundingBox();
    await page.mouse.move(x + 22, y + 73, { steps: 8 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: process.env.MENU_PREVIEW + "-" + name + ".png",
      clip: { x: 912, y: Math.round(y - 20), width: 188, height: 184 } });
  }
  await preview("general");
  const [panel] = await Promise.all([context.waitForEvent("page"), shortcut(1)]);
  await panel.waitForSelector("#collapseBall");
  await panel.locator(".brand").evaluate(img => img.decode());
  assert.match(panel.url(), /panel.html\?sourceWindow=\d+/);
  await panel.waitForSelector("#tuyaDeviceView");
  await shortcut(0);
  await panel.waitForSelector("#jiraView");
  await shortcut(1);
  await panel.waitForSelector("#tuyaDeviceView");
  await panel.fill("#tuyaSn", "GK01046B9NA0001P01");
  assert.equal(await panel.inputValue("#tuyaUuid"), "uuid82444486ebeab4a1");
  await panel.click("#setup");
  await panel.uncheck("#ballEnabled");
  await host.waitFor({ state: "detached" });
  await panel.check("#ballEnabled");
  await host.waitFor();
  await page.reload();
  await host.waitFor();
  assert.equal((await host.boundingBox()).x, 1046);
  const dragTo = async (x, y) => {
    await host.hover();
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
  };
  await dragTo(120, 650);
  await panel.waitForFunction(async () => (await chrome.windows.getCurrent()).left < 200);
  await dragTo(980, 150);
  await panel.waitForFunction(async () => (await chrome.windows.getCurrent()).left > 500);
  const upper = await panel.evaluate(async () => (await chrome.windows.getCurrent()).top);
  await dragTo(980, 690);
  await panel.waitForFunction(async top => (await chrome.windows.getCurrent()).top > top + 50, upper);
  await page.goto("https://jira.example/");
  await host.click();
  await panel.waitForSelector("#jiraView");
  await page.goto("https://platform.tuya.com/");
  await shortcut(1);
  await panel.waitForSelector("#tuyaLogView");
  await shortcut(0);
  await panel.waitForSelector("#tuyaDeviceView");
  if (process.env.MENU_PREVIEW) {
    await dragTo(980, 280);
    await preview("tuya");
  }
  await page.goto("https://demo.example/");
  await assertNoBall();
  await page.goto("https://jira.example/");
  await panel.click("#setup");
  await panel.click("#collapseBall");
  await panel.waitForFunction(async () => (await chrome.windows.getCurrent()).state === "minimized");
  await dragTo(120, 650);
  await page.waitForFunction(() => document.documentElement.lastElementChild.getBoundingClientRect().left === 10);
  await host.click();
  await panel.waitForFunction(async () => {
    const win = await chrome.windows.getCurrent();
    return win.state === "normal" && win.left < 200;
  });
  assert.equal(context.pages().length, 2);
  assert.equal(await panel.inputValue("#tuyaSn"), "GK01046B9NA0001P01");
  await panel.click("#tab-tuya");
  await panel.selectOption("#tuyaDataCenter", "CN");
  // Keep browser-initiated navigations local even when they bypass Playwright routing.
  await panel.evaluate(() => {
    const create = chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create = async options => {
      window.requestedUrl = options.url;
      const tab = await create({ ...options, url: "about:blank" });
      window.createdTab = tab.id;
      return tab;
    };
  });
  const openedInSource = async url => {
    await panel.waitForFunction(async url => {
      const windowId = Number(new URLSearchParams(location.search).get("sourceWindow"));
      const [tab] = await chrome.tabs.query({ windowId, active: true });
      return window.requestedUrl === url && tab.id === window.createdTab;
    }, url);
  };
  await panel.click("#tuyaDeviceSearch");
  await openedInSource("https://platform.tuya.com/device/device");
  await panel.click("#tab-jira");
  await panel.click("#openJira");
  await openedInSource("https://jira.example");
  console.log("PASS: supported sites, Jira link, drag, docking, popup, SN, visibility, persistence, restore and source window");
} finally {
  await context.close();
}
