export function choiceKey(jira, issueKey, action) {
  return "choices:" + JSON.stringify([jira, issueKey.split("-")[0], action.id, action.name]);
}

// A submitted form can still fail validation. Keep its snapshot in memory until
// Jira confirms the transition, even if the tab reloads or the panel closes.
const pending = new Map();

export async function recordSubmission(message, sender) {
  const { jira, key, issueId, action, state, updated, choices } = message;
  if (!sender.tab || sender.frameId !== 0 || !sender.url?.startsWith(jira + "/") ||
      !/^[A-Z][A-Z0-9_]*-\d+$/.test(key) || !/^\d+$/.test(action.id) || !state) return;
  const storageKey = choiceKey(jira, key, action);
  // A retry (also a native submit following a click) supersedes the first
  // attempt on this issue, even if the user chooses a different transition.
  const attempt = JSON.stringify([jira, key]);
  pending.set(attempt, message);
  try {
    const url = jira + "/rest/api/2/issue/" + encodeURIComponent(key) + "?fields=status,updated";
    for (const delay of [300, 600, 1200, 2400, 4000]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      const { connection } = await chrome.storage.local.get("connection");
      if (connection?.jira !== jira || pending.get(attempt) !== message) return;
      const response = await fetch(url, {
        credentials: "include", redirect: "error", cache: "no-store",
        headers: { Accept: "application/json" }, signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) return;
      const result = await response.json();
      if (result.key !== key || (issueId && String(result.id) !== issueId)) return;
      const status = result.fields?.status?.name;
      if (!status || (action.to && status !== action.to)) continue;
      if (status === state) {
        // A self-transition also needs a newer issue and a dismissed dialog.
        if (action.to !== state || !updated || !(Date.parse(result.fields.updated) > Date.parse(updated))) continue;
        const [check] = await chrome.scripting.executeScript({
          target: { tabId: sender.tab.id },
          func: key => {
            const dialogs = document.querySelectorAll("[role=dialog], .jira-dialog, [id^=workflow-transition-]");
            return document.querySelector("#key-val, #issuekey-val")?.textContent.trim() === key &&
              ![...dialogs].some(el => el.getClientRects().length && el.querySelector("form"));
          },
          args: [key]
        });
        if (!check?.result) continue;
      }
      const config = await chrome.storage.local.get("connection");
      if (config.connection?.jira !== jira || pending.get(attempt) !== message) return;
      await chrome.storage.local.set({ [storageKey]: choices });
      return true;
    }
  } finally {
    if (pending.get(attempt) === message) pending.delete(attempt);
  }
}
