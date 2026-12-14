import test from "node:test";
import assert from "node:assert/strict";
import { configuration, origins, messagesFor, decision, dueDate } from "../extension/ai.js";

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
test("过滤虚构流程、无效日期及无效选项", () => {
  const result = decision('{"id":"123","analysis":"测试","days":1000,"report":"xxx"}', []);
  assert.equal(result.id, "");
  assert.equal(result.days, null);
  assert.equal(result.report, "");
  assert.throws(() => decision("invalid", []));
  assert.equal(decision('```json\n{"id":21,"analysis":"OK"}\n```', [{ id: "21" }]).id, "21");
});
test("建议日期按本地时间跳过周末", () => {
  const friday = new Date(2026, 11, 11, 23, 50);
  assert.equal(dueDate(2, friday), "2026-12-15");
  assert.equal(dueDate(0, friday), "2026-12-11");
  assert.equal(dueDate(null), "");
});
