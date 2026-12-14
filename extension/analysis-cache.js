// Code evidence belongs to the issue. A workflow recommendation belongs to one state.
export async function analysisKey(settings, issue) {
  const input = JSON.stringify([
    settings.jira, issue.key, issue.issueId, issue.summary, issue.description,
    settings.project?.id, settings.project?.path, settings.endpoint, settings.model
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return "analysis:" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

export function workflowKey(issue) {
  const actions = issue.transitions.map(({ id, name, to }) => [id, name, to]);
  actions.sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([issue.state, issue.status, issue.resolution, issue.priority, issue.type, actions]);
}

// Keep only the parsed response and workflow identity, never the source preview or API key.
export async function rememberAnalysis(key, issue, advice) {
  const store = chrome.storage.session;
  const entry = { advice, workflow: workflowKey(issue), time: Date.now() };
  const previous = await store.get(null);
  const expired = Object.keys(previous).filter(k => k.startsWith("analysis:") && k !== key)
    .sort((a, b) => previous[b].time - previous[a].time).slice(19);
  if (expired.length) await store.remove(expired);
  await store.set({ [key]: entry });
}

export async function recallAnalysis(key, issue) {
  const entry = (await chrome.storage.session.get(key))[key];
  if (!entry) return null;
  const changed = entry.workflow !== workflowKey(issue);
  const advice = changed ? { ...entry.advice, id: "", reason: "" } : entry.advice;
  return { advice, changed };
}
