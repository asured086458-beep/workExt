import { recordSubmission } from "./choices.js";

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

async function ballState() {
  const { ballEnabled = true, ballPosition } = await chrome.storage.local.get(["ballEnabled", "ballPosition"]);
  return { enabled: ballEnabled, side: ballPosition?.side || "left", ratio: ballPosition?.ratio ?? 0.72 };
}

chrome.storage.local.onChanged.addListener(async changes => {
  if (!changes.ballEnabled && !changes.ballPosition) return;
  const state = await ballState();
  for (const tab of await chrome.tabs.query({})) {
    chrome.tabs.sendMessage(tab.id, { type: "ball-state", ...state }).catch(() => {});
  }
});

// A click immediately after dropping the ball must wait for the position update.
const pendingWindows = new Map();
function openAssistant(windowId, { type, side, x, y, bounds, target }, pageUrl) {
  const previous = pendingWindows.get(windowId) || Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    const moving = type === "ball-position";
    if (!moving && !target) {
      const page = new URL(pageUrl);
      const { connection } = await chrome.storage.local.get("connection");
      if ((connection?.jira && page.origin === new URL(connection.jira).origin) ||
          /(^|\.)jira\./.test(page.hostname) || page.hostname.endsWith(".atlassian.net")) target = "jira";
    }
    const base = chrome.runtime.getURL("panel.html?sourceWindow=" + windowId);
    const url = target ? base + "&target=" + encodeURIComponent(target) : base;
    const existing = (await chrome.runtime.getContexts({})).find(context =>
      context.documentUrl === base || context.documentUrl?.startsWith(base + "&"));
    let popup = existing && await chrome.windows.get(existing.windowId);
    if (moving && popup?.state !== "normal") return;
    if (popup?.state === "minimized") {
      popup = await chrome.windows.update(popup.id, { state: "normal" });
    }
    const width = popup?.width ?? Math.min(400, bounds.width);
    const height = popup?.height ?? Math.min(680, bounds.height - 16);
    const clamp = (value, start, space) => Math.round(Math.max(start, Math.min(value, start + space)));
    const left = clamp(side === "left" ? x : x - width, bounds.left, bounds.width - width);
    const top = clamp(y - height / 2, bounds.top, bounds.height - height);
    const options = { type: "popup", url, width, height, focused: true };
    try {
      if (popup) await chrome.windows.update(popup.id, { left, top, focused: true });
      else await chrome.windows.create({ ...options, left, top });
    } catch (error) {
      if (!/bounds|screen space/i.test(error.message)) throw error;
      if (popup) await chrome.windows.update(popup.id, { focused: true });
      else await chrome.windows.create(options);
    }
    if (popup && target && !moving) {
      await chrome.runtime.sendMessage({ type: "ball-navigate", windowId, target });
    }
  }).finally(() => {
    if (pendingWindows.get(windowId) === task) pendingWindows.delete(windowId);
  });
  pendingWindows.set(windowId, task);
  return task;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.tab || sender.frameId !== 0) return;
  let task;
  switch (message?.type) {
    case "ball-init": task = ballState(); break;
    case "ball-position":
      task = Promise.all([
        chrome.storage.local.set({ ballPosition: { side: message.side, ratio: message.ratio } }),
        openAssistant(sender.tab.windowId, message)
      ]).then(() => true);
      break;
    case "ball-open": task = openAssistant(sender.tab.windowId, message, sender.url); break;
    default: return;
  }
  task.then(result => respond(result ?? true), error => {
    console.warn("悬浮球操作失败", error);
    respond(false);
  });
  return true;
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "workflow-submit") return;
  recordSubmission(message, sender).then(saved => respond(!!saved), () => respond(false));
  return true;
});
