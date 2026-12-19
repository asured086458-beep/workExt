import test from "node:test";
import assert from "node:assert/strict";
import { collectLogCsv, logFilename } from "../extension/log-export.js";

const range = { startText: "2026-12-18 23:30:00", endText: "2026-12-19 00:30:00" };
const dc = { id: "US", label: "美西数据中心" };
const headers = ["序号", "时间(GMT+8)", "事件详情"];
const row = (number, time = range.endText, detail = "相同事件") => ({ number, time, cells: [String(number), time, detail] });
const settings = { dc, deviceId: "device_1", range, signal: new AbortController().signal, progress() {} };

test("合并跨午夜的页面，只保留时间范围内的记录，保留同一毫秒的不同序号", async () => {
  const calls = [];
  const result = await collectLogCsv({ ...settings, readPage: async after => {
    calls.push(after);
    if (!after) return { headers, rows: [row(1, "2026-12-19 00:30:01"), row(2, range.endText + ".987")], hasNext: true };
    return { headers, rows: [row(3, range.endText + ".987"), row(4, range.startText), row(5, "2026-12-18 23:29:59.999")], hasNext: false };
  } });
  assert.deepEqual(calls, [0, 2]);
  assert.equal(result.count, 3);
  assert.equal(result.pages, 2);
  assert.deepEqual([...new Uint8Array(await result.file.slice(0, 3).arrayBuffer())], [239, 187, 191]);
  const csv = await result.file.text();
  assert.equal(csv.match(/时间\(GMT\+8\)/g).length, 1);
  assert.equal(csv.match(/00:30:00.987/g).length, 2);
  assert.doesNotMatch(csv, /23:29:59|00:30:01/);
});

test("CSV 对逗号、换行、引号及公式前缀做安全处理，文件名不包含目录", async () => {
  const deviceId = "../dev:001";
  const { file } = await collectLogCsv({ ...settings, deviceId, readPage: async () => ({ headers, hasNext: false,
    rows: [row(1, range.endText, '字段,"引号"\n第二行'), row(2, range.startText, ' =SUM(1,2)')] }) });
  const csv = await file.text();
  assert.ok(csv.includes('"字段,""引号""\n第二行"'));
  assert.ok(csv.includes('"\' =SUM(1,2)"'));
  assert.equal(logFilename(dc, deviceId, range), "tuya_US____dev_001_20261218_233000_20261219_003000.csv");
});

test("空结果不生成文件，页码重复、漏页、时间格式异常和分页失败都终止导出", async () => {
  const empty = await collectLogCsv({ ...settings, readPage: async () => ({ rows: [], hasNext: false }) });
  assert.equal(empty.file, null);
  for (const page of [
    { headers, rows: [row(1)] }, { headers, rows: [row(3)] }, { headers, rows: [row(2, "--")] },
    { timeout: true }, { loginRequired: true }, { error: "筛选条件已改变" }, { headers: ["时间"], rows: [row(2)] }
  ]) {
    await assert.rejects(collectLogCsv({ ...settings, readPage: async after => after ? page : { headers, rows: [row(1)], hasNext: true } }));
  }
});

test("下载中取消后不再读取后续页面", async () => {
  const controller = new AbortController();
  let requests = 0;
  await assert.rejects(collectLogCsv({ ...settings, signal: controller.signal, progress: () => controller.abort(), readPage: async () => {
    requests++;
    return { headers, rows: [row(1)], hasNext: true };
  } }), { name: "AbortError" });
  assert.equal(requests, 1);
});
