import test from "node:test";
import assert from "node:assert/strict";
import { normalizePath, openFolder, searchProject } from "../extension/project.js";
import { messagesFor } from "../extension/ai.js";

const issue = { summary: "【App】Owner 权限转移后仍能操作 Fence Response 开关", transitions: [] };
const directory = children => ({
  kind: "directory",
  async *values() {
    for (const [name, value] of Object.entries(children)) {
      if (typeof value === "string") yield { name, kind: "file", getFile: async () => new Blob([value]) };
      else yield { name, ...directory(value) };
    }
  }
});
const scan = (children, data = issue) => searchProject(directory(children), "", data, new AbortController().signal);

test("限制项目子目录并拒绝未授权访问", async () => {
  assert.equal(normalizePath(" module_launcher\\src/ "), "module_launcher/src");
  for (const path of ["/etc", "C:\\", "src/../app", ".git", "app/build", "app/node_modules"]) {
    assert.throws(() => normalizePath(path));
  }
  await assert.rejects(openFolder({ queryPermission: async () => "prompt" }, ""), /重新授权/);
});

test("按相关性提取位置，跳过构建、依赖、密钥、二进制及超大文件", async () => {
  const files = {
    build: { "Owner.kt": "ignore" }, node_modules: { "owner.js": "ignore" },
    ".git": { "owner.kt": "ignore" }, "Secrets.kt": "owner", ".env": "owner",
    "Owner.java": "owner\0", "large.xml": "owner".repeat(90000),
    "Unrelated.js": "const z = 42", "role.swift": "var role = 3",
    src: { "FenceResponse.kt": "\n".repeat(20) + 'val apiKey = "private-value"\nfun allowFenceResponse() = isOwner && enabled' }
  };
  const { snippets } = await scan(files);
  assert.equal(snippets.length, 2);
  assert.equal(snippets[0].path, "src/FenceResponse.kt");
  assert.equal(snippets[0].startLine, 14);
  const payload = messagesFor(issue, snippets)[1].content;
  assert.match(payload, /allowFenceResponse/);
  assert.doesNotMatch(payload, /private-value|ignore|Unrelated/);
});

test("中文关键词可匹配英文代码，最多提供五个片段，无关工单不附源码", async () => {
  const files = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [i + ".kt", "val isOwner = true"]));
  assert.equal((await scan(files, { summary: "权限转移" })).snippets.length, 5);
  const { snippets } = await scan(files, { summary: "地图缩放异常" });
  assert.equal(snippets.length, 0);
  assert.ok(!messagesFor(issue, snippets)[1].content.includes("sourceCode"));
});

test("切换工单时终止旧的检索", async () => {
  const signal = AbortSignal.abort();
  await assert.rejects(searchProject(directory({ "Owner.kt": "owner" }), "", issue, signal), { name: "AbortError" });
});
