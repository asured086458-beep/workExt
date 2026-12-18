import test from "node:test";
import assert from "node:assert/strict";
import { configuration, origins, messagesFor, decision, localDate } from "../extension/ai.js";
import { analysisKey, workflowKey } from "../extension/analysis-cache.js";

const params = { jira: "http://192.168.2.70:8080/", endpoint: "https://service.example/v1/", model: "model", key: "test" };
test("兼容接口路径和精确站点权限", () => {
  const result = configuration(params);
  assert.equal(result.endpoint, "https://service.example/v1/chat/completions");
  assert.deepEqual(configuration(result), result);
  assert.deepEqual(origins(result), ["http://192.168.2.70/*", "https://service.example/*"]);
  assert.equal(configuration({ ...params, endpoint: "http://localhost:8088" }).endpoint, "http://localhost:8088/v1/chat/completions");
  for (const endpoint of ["http://service.example/v1", "https://name:pass@service.example", "https://service.example?key=secret"]) {
    assert.throws(() => configuration({ ...params, endpoint }));
  }
});
test("分析内容只包含允许的字段", () => {
  const [, message] = messagesFor({
    key: "TEST-1", summary: "测试", assignee: "hello", state: "待分析", transitions: [{ id: "9", name: "分析", screen: true }]
  });
  assert.deepEqual(JSON.parse(message.content), { summary: "测试", status: "待分析", transitions: [{ id: "9", name: "分析" }] });
});
test("过滤虚构流程、模型建议天数及无效选项", () => {
  const result = decision('{"id":"123","analysis":"测试","days":2,"report":"xxx"}', []);
  assert.equal(result.id, "");
  assert.equal(result.days, undefined);
  assert.equal(result.report, "");
  assert.throws(() => decision("invalid", []));
  assert.equal(decision('```json\n{"id":21,"analysis":"OK"}\n```', [{ id: "21" }]).id, "21");
});
test("计划解决日期使用本机日历日期，周末和跨年均不顺延", () => {
  assert.equal(localDate(new Date(2026, 11, 19, 0, 1)), "2026-12-19");
  assert.equal(localDate(new Date(2026, 11, 20, 23, 59)), "2026-12-20");
  assert.equal(localDate(new Date(2027, 0, 1)), "2027-01-01");
});

test("同一问题流转后复用分析，标题、描述、项目或模型变化时隔离", async () => {
  const config = { ...params, project: { id: "one", path: "src" } };
  const issue = { key: "TEST-1", summary: "摘要", description: "描述", state: "定位", transitions: [{ id: "1" }] };
  const moved = { ...issue, state: "回归", transitions: [{ id: "2" }] };
  const key = await analysisKey(config, issue);
  assert.equal(await analysisKey(config, moved), key);
  assert.notEqual(workflowKey(issue), workflowKey(moved));
  for (const change of [{ key: "TEST-2" }, { summary: "新标题" }, { description: "新描述" }]) {
    assert.notEqual(await analysisKey(config, { ...issue, ...change }), key);
  }
  for (const change of [{ model: "new" }, { project: { id: "two", path: "src" } }, { project: { id: "one", path: "test" } }]) {
    assert.notEqual(await analysisKey({ ...config, ...change }, issue), key);
  }
});

test("批量草稿只接受当前可用流程，过滤非法字段", () => {
  const result = decision(JSON.stringify({
    analysis: "原因", id: "1", comment: "定位",
    drafts: [{ id: "2", days: 100, report: "无", comment: "回归" }, { id: "3", comment: "忽略" }]
  }), [{ id: "1" }, { id: "2" }]);
  assert.deepEqual(result.drafts.map(d => d.comment), ["定位", "回归"]);
  assert.equal(result.drafts[1].days, undefined);
  assert.equal(result.drafts[1].report, "");
});
