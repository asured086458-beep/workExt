import assert from "node:assert/strict";
import test from "node:test";
import { choiceKey, recordSubmission } from "../extension/choices.js";

const jira = "https://jira.example/team";
const action = { id: "21", name: "Review", to: "待审核" };
const sender = { url: jira + "/browse/TEST-8", tab: { id: 1 }, frameId: 0 };
const submission = {
  jira, key: "TEST-8", issueId: "88", action, state: "定位中",
  choices: { priority: "中", feature: "设备", child: "升级", customfield_10: "手动" }
};

test("同站点、同项目、同流程共享上次提交，其他流程互不影响", () => {
  const key = choiceKey(jira, "TEST-8", action);
  assert.equal(key, choiceKey(jira, "TEST-9", action));
  assert.notEqual(key, choiceKey(jira, "OTHER-8", action));
  assert.notEqual(key, choiceKey(jira + "2", "TEST-8", action));
  assert.notEqual(key, choiceKey(jira, "TEST-8", { ...action, id: "31" }));
  assert.notEqual(key, choiceKey(jira, "TEST-8", { ...action, name: "Back" }));
});

test("只保存核实通过的提交，重试取最后选项，取消选择不残留旧值", async t => {
  const key = choiceKey(jira, submission.key, action);
  const stored = { connection: { jira }, [key]: { priority: "高" } };
  const result = { key: submission.key, id: "88", fields: { status: { name: submission.state } } };
  let closed = false;
  globalThis.chrome = {
    storage: { local: { get: async () => stored, set: async data => Object.assign(stored, data) } },
    scripting: { executeScript: async () => [{ result: closed }] }
  };
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, "setTimeout", callback => queueMicrotask(callback));
  const get = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, jira + "/rest/api/2/issue/TEST-8?fields=status,updated");
    assert.equal(options.method || "GET", "GET");
    return { ok: true, json: async () => result };
  });
  await recordSubmission(submission, { ...sender, url: "https://jira.example/other/" });
  assert.equal(get.mock.callCount(), 0);
  await recordSubmission(submission, sender);
  result.fields.status.name = "另一流程";
  await recordSubmission(submission, sender);
  result.fields.status.name = action.to;
  result.id = "89";
  await recordSubmission(submission, sender);
  assert.deepEqual(stored[key], { priority: "高" });
  result.id = "88";
  await Promise.all([
    recordSubmission({ ...submission, choices: { priority: "低" } }, sender),
    recordSubmission(submission, sender)
  ]);
  assert.deepEqual(stored[key], submission.choices);
  const sameState = { ...submission, state: action.to, choices: {}, updated: "2026-12-18T10:00:00Z" };
  result.fields.updated = "2026-12-18T10:00:01Z";
  await recordSubmission(sameState, sender);
  assert.deepEqual(stored[key], submission.choices);
  closed = true;
  await recordSubmission(sameState, sender);
  assert.deepEqual(stored[key], {});
  delete stored.connection;
  await recordSubmission(submission, sender);
  assert.deepEqual(stored[key], {});
});
