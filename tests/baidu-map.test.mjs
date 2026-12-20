import { test } from "node:test";
import assert from "node:assert/strict";
import { mapShapes, toBaidu, project, drawOnBaidu } from "../extension/baidu-map.js";

test("北京公开地标的 WGS84 坐标转百度经纬度和桌面地图投影", () => {
  const point = toBaidu([39.90872, 116.39748]);
  assert.ok(Math.abs(point[0] - 116.4101) < 0.0001);
  assert.ok(Math.abs(point[1] - 39.91646) < 0.0001);
  const [x, y] = project(point);
  assert.ok(Math.abs(x - 12958854) < 5 && Math.abs(y - 4826135) < 5);
  assert.throws(() => project([0, 80]), /纬度/);
});

test("百度地图就绪后一次绘制所有边界并调整视野，不传设备字段", () => {
  const overlays = [];
  const shapes = mapShapes([{ center: [39.90872,116.39748], radius: 55, policy: 1, id: "private" },
    { vertices: [[39.908,116.3984],[39.908,116.399],[39.9085,116.399]], policy: 2 }]);
  const run = new Function("window", "location", "shapes", "return (" + drawOnBaidu + ")(shapes)");
  const location = { origin: "https://map.baidu.com" };
  assert.equal(run({}, location, shapes), false);
  const map = { getZoom: () => 14, addOverlay: o => overlays.push(o), setViewport: p => { map.points = p; } };
  const BMap = { Point: class {}, Polygon: class { constructor(path, options) { Object.assign(this, {path, options}); } } };
  assert.ok(run({ map, BMap }, location, shapes));
  assert.equal(map.points.length, 99);
  assert.equal(overlays.length, 2);
  assert.notEqual(overlays[0].options.strokeColor, overlays[1].options.strokeColor);
  assert.deepEqual(shapes.map(s => s.color), ["#1677ff", "#eab308"]);
  assert.doesNotMatch(JSON.stringify(shapes), /private/);
});

test("单围栏保持绿/红配色，多围栏 keep-in 为蓝色、keep-out 为黄色", () => {
  const keepIn = { vertices: [[31.337, 120.671], [31.337, 120.672], [31.338, 120.672]], policy: 1 };
  const keepOut = { center: [31.3375, 120.6715], radius: 20, policy: 2 };
  assert.deepEqual(mapShapes([keepIn]).map(s => s.color), ["#007768"]);
  assert.deepEqual(mapShapes([keepOut]).map(s => s.color), ["#c43b27"]);
  assert.deepEqual(mapShapes([keepIn, keepOut]).map(s => s.color), ["#1677ff", "#eab308"]);
});

test("WebGL 模式下使用位于建筑层之上的 SVG 覆盖层绘制，并随缩放/调整尺寸重绘", () => {
  const shapes = mapShapes([{ vertices: [[31.3373, 120.67091], [31.33737, 120.67135], [31.33705, 120.67145]], policy: 1 }]);
  const makeEl = tag => {
    const el = {
      tag, attrs: {}, children: [], style: { cssText: "" }, parent: null,
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(child) { child.parent = this; this.children.push(child); },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
    };
    return el;
  };
  const labelPane = makeEl("div");
  const listeners = new Map();
  let offset = 0, added;
  const map = {
    getZoom: () => 19,
    getRenderType: () => "webgl",
    getPanes: () => ({ labelPane }),
    getSize: () => ({ width: 800, height: 600 }),
    pointToPixel: (pt, opts) => {
      assert.equal(opts.useRound, false);
      return Number.isFinite(pt.x) ? { x: offset + 10, y: offset + 20 } : { x: NaN, y: 0 };
    },
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); },
    addOverlay: ov => { added = ov; ov.initialize(map); },
    setViewport: (pts, opts) => {
      map.points = pts;
      assert.equal(opts.noAnimation, true);
      offset = 50;
    }
  };
  class Overlay {}
  class Point { constructor(x, y) { this.x = x; this.y = y; } }
  const run = new Function("window", "location", "document", "shapes", "return (" + drawOnBaidu + ")(shapes)");
  assert.ok(run({ map, BMap: { Overlay, Point } }, { origin: "https://map.baidu.com" }, { createElementNS: (_, tag) => makeEl(tag) }, shapes));
  assert.equal(added.enableMassClear, false);
  assert.equal(labelPane.children.length, 1);
  const svg = labelPane.children[0];
  assert.match(svg.style.cssText, /pointer-events:none/);
  assert.match(svg.style.cssText, /overflow:visible/);
  assert.equal(svg.attrs.viewBox, "0 0 800 600");
  assert.equal(svg.children[0].attrs.points, "60.00,70.00 60.00,70.00 60.00,70.00");
  offset = 100;
  listeners.get("resize")();
  assert.equal(svg.children[0].attrs.points, "110.00,120.00 110.00,120.00 110.00,120.00");
  added.remove();
  assert.equal(labelPane.children.length, 0);
  assert.equal(listeners.size, 0);
});
