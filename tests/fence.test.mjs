import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeSlot, parseFences, parseManualFence } from "../extension/fence.js";

const clear = "0102000001a282d03af3";
test("手动解析单槽，缺坐标时仍可查看完整 JSON，清空指令不绘图", () => {
  const raw = json("sample", { shape: 1, vertex_count: 4, center: undefined, radius_mm: 0 });
  const result = parseManualFence(btoa(raw));
  assert.deepEqual(JSON.parse(result.decoded), JSON.parse(raw));
  assert.match(result.notice, /缺少多边形顶点坐标/);
  assert.deepEqual(result.fences, []);
  assert.match(parseManualFence(clear).notice, /清空/);
  assert.equal(parseManualFence(json("sample")).fences.length, 1);
  assert.equal(JSON.parse(parseManualFence(polygon).decoded).fences[0].vertices.length, 4);
});
const polygon = "0101000001a282d03af30201154643323133333035333635303235343138303339300102010412adb02647ecee6412adb02647ecfa6212ada28447ecfa6212ada28e47ecee64";
const circle = "0101000001a282d03af302010141010100fffffffffffffffe00004e20";
const json = (id, changes = {}) => JSON.stringify({ operation: 1, created_at_ms: 100, default_policy: 2, fence_count: 1,
  fences: [{ fence_id: id, enabled: true, inside_policy: 1, shape: 0, center: { lat_e7: -1, lon_e7: -2 }, radius_mm: 20000, ...changes }] });

test("JSON 原文、UTF-8 hex 和 Base64 支持负坐标、中文名称、毫米半径", () => {
  const raw = json("示例");
  for (const input of [raw, Buffer.from(raw).toString("hex"), Buffer.from(raw).toString("base64")]) {
    assert.deepEqual(decodeSlot(input), { id: "示例", format: "JSON", enabled: true, policy: 1, radius: 20, center: [-1e-7, -2e-7] });
  }
  assert.deepEqual(decodeSlot(circle), { ...decodeSlot(json("A")), format: "二进制" });
});

test("二进制草案示例与 JSON 多边形按绘制顺序还原", () => {
  const points = [[31.337271,120.670986],[31.337271,120.671293],[31.336922,120.671293],[31.336923,120.670986]];
  const vertices = points.map(([lat, lon]) => ({ lat_e7: Math.round(lat * 1e7), lon_e7: Math.round(lon * 1e7) }));
  for (const raw of [polygon, Buffer.from(polygon, "hex").toString("base64"), json("B", { shape: 1, vertex_count: 4, vertices })]) {
    assert.deepEqual(decodeSlot(raw).vertices, points);
  }
});

test("五槽按固件顺序处理，清空槽后忽略旧值，损坏槽保留此前结果", () => {
  const empty = Buffer.from('{"operation":2,"created_at_ms":100}').toString("base64");
  assert.deepEqual(parseFences([empty, polygon]).fences, []);
  assert.deepEqual(parseFences([json("x"), polygon, clear, "invalid"]).fences.map(f => f.dp), [246, 242]);
  assert.deepEqual(parseFences([1,2,3,4,5].map(i => json(String(i)))).fences.map(f => f.dp), [246,242,243,244,245]);
  const gap = parseFences([circle, "-", polygon]);
  assert.equal(gap.fences.length, 1);
  assert.match(gap.notice, /242/);
  assert.match(parseFences([circle, circle]).notice, /重复/);
  assert.equal(parseFences([json("a", { enabled: false }), clear]).fences.length, 0);
});

test("手动解析支持多围栏 JSON，单槽设备解码仍限制单一围栏", () => {
  const multi = JSON.stringify({
    operation: 1, created_at_ms: 1797491014387, default_policy: 2, fence_count: 3,
    fences: [
      { fence_id: "IN-1", enabled: true, inside_policy: 1, shape: 1, vertex_count: 4,
        vertices: [
          { lat_e7: 313376000, lon_e7: 1206706000 }, { lat_e7: 313376000, lon_e7: 1206718000 },
          { lat_e7: 313367000, lon_e7: 1206718000 }, { lat_e7: 313367000, lon_e7: 1206706000 }
        ] },
      { fence_id: "OUT-1", enabled: true, inside_policy: 2, shape: 1, vertex_count: 4,
        vertices: [
          { lat_e7: 313373000, lon_e7: 1206709100 }, { lat_e7: 313373700, lon_e7: 1206713500 },
          { lat_e7: 313370500, lon_e7: 1206714500 }, { lat_e7: 313369500, lon_e7: 1206710400 }
        ] },
      { fence_id: "OUT-2", enabled: true, inside_policy: 2, shape: 0,
        center: { lat_e7: 313368800, lon_e7: 1206715200 }, radius_mm: 20000 }
    ]
  });
  const result = parseManualFence(multi);
  assert.equal(result.notice, "");
  assert.deepEqual(result.fences.map(f => [f.number, f.id, f.policy]), [
    [1, "IN-1", 1], [2, "OUT-1", 2], [3, "OUT-2", 2]
  ]);
  assert.throws(() => decodeSlot(multi));
  assert.match(parseManualFence(multi.replace('"fence_count":3', '"fence_count":2')).notice, /不一致/);
  assert.match(parseManualFence(multi.replace('"OUT-1"', '"IN-1"')).notice, /重复/);
  const onlyOneEnabled = multi.replace('"enabled":true,"inside_policy":2,"shape":1', '"enabled":false,"inside_policy":2,"shape":1')
    .replace('"enabled":true,"inside_policy":2,"shape":0', '"enabled":false,"inside_policy":2,"shape":0');
  assert.equal(parseManualFence(onlyOneEnabled).fences.length, 1);
  assert.match(parseManualFence(multi.replaceAll('"enabled":true', '"enabled":false')).notice, /没有生效围栏/);
});

test("拒绝截断、超长、非法标志、错误顶点数、越界坐标和非法半径", () => {
  for (const value of [clear + "ff", polygon.slice(2), polygon.slice(0,-2), polygon + "ab", polygon.replace("01020104", "01020102"),
    circle.replace("410101", "410301"), circle.slice(0,-8) + "00000000", json("x", { radius_mm: 0 }),
    json("x", { center: { lat_e7: 900000001, lon_e7: 0 } }), "{bad", "---"]) assert.throws(() => decodeSlot(value));
});
