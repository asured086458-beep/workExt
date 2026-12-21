import { fenceColor } from "./fence.js";

export const BAIDU_ORIGIN = "https://map.baidu.com/*";

// WGS84 -> GCJ-02 -> BD-09. Keep the conversion local to the side panel.
export function toBaidu([lat, lng]) {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) return [lng, lat];
  const x = lng - 105, y = lat - 35;
  const { sin, cos, sqrt, PI } = Math;
  const wave = (n, a, b, c, d) => (a * sin(n * PI * b) + c * sin(n * PI * d)) * 2 / 3;
  const common = wave(x, 20, 6, 20, 2);
  const dy = -100 + 2*x + 3*y + 0.2*y*y + 0.1*x*y + 0.2*sqrt(Math.abs(x)) + common +
    wave(y, 20, 1, 40, 1/3) + wave(y, 160, 1/12, 320, 1/30);
  const dx = 300 + x + 2*y + 0.1*x*x + 0.1*x*y + 0.1*sqrt(Math.abs(x)) + common +
    wave(x, 20, 1, 40, 1/3) + wave(x, 150, 1/12, 300, 1/30);
  const rad = lat * PI / 180;
  const e2 = 0.006693421622965943;
  const factor = 1 - e2 * sin(rad) ** 2;
  const a = 6378245 / sqrt(factor);
  const gcjX = lng + dx * 180 / (a * cos(rad) * PI);
  const gcjY = lat + dy * 180 * factor / (a * (1 - e2) * PI);
  const k = PI * 3000 / 180;
  const r = Math.hypot(gcjX, gcjY) + 0.00002 * sin(gcjY * k);
  const angle = Math.atan2(gcjY, gcjX) + 0.000003 * cos(gcjX * k);
  return [r * cos(angle) + 0.0065, r * sin(angle) + 0.006];
}

// Baidu desktop maps use BD-09 Mercator meters, not Web Mercator.
// Piecewise LL2MC polynomial coefficients, ordered by lower latitude bound.
const bands = [
  [60, 0.0008277824516172526, 111320.7020463578, 647795574.6671607, -4082003173.641316, 10774905663.51142, -15171875531.51559, 12053065338.62167, -5124939663.577472, 913311935.9512032, 67.5],
  [45, 0.00337398766765, 111320.7020202162, 4481351.045890365, -23393751.19931662, 79682215.47186455, -115964993.2797253, 97236711.15602145, -43661946.33752821, 8477230.501135234, 52.5],
  [30, 0.00220636496208, 111320.7020209128, 51751.86112841131, 3796837.749470245, 992013.7397791013, -1221952.21711287, 1340652.697009075, -620943.6990984312, 144416.9293806241, 37.5],
  [15, -0.0003441963504368392, 111320.7020576856, 278.2353980772752, 2485758.690035394, 6070.750963243378, 54821.18345352118, 9540.606633304236, -2710.55326746645, 1405.483844121726, 22.5],
  [0, -0.0003218135878613132, 111320.7020701615, 0.00369383431289, 823725.6402795718, 0.46104986909093, 2351.343141331292, 1.58060784298199, 8.77738589078284, 0.37238884252424, 7.45]
];

export function project([lng, lat]) {
  if (Math.abs(lat) > 74) throw new Error("围栏超出百度地图支持的纬度范围。");
  const c = bands.find(([min]) => Math.abs(lat) >= min);
  const t = Math.abs(lat) / c[10];
  let y = c[9];
  for (let i = 8; i >= 3; i--) y = y * t + c[i];
  return [Math.sign(lng) * (c[1] + c[2] * Math.abs(lng)), Math.sign(lat) * y];
}

// Project the whole circle boundary so a meter radius stays accurate at different latitudes.
function circlePoints([lat, lng], radius) {
  const rad = Math.PI / 180;
  const d = radius / 6371008.8;
  const phi = lat * rad;
  return Array.from({ length: 96 }, (_, i) => {
    const angle = i * Math.PI / 48;
    const next = Math.asin(Math.sin(phi) * Math.cos(d) + Math.cos(phi) * Math.sin(d) * Math.cos(angle));
    const delta = Math.atan2(Math.sin(angle) * Math.sin(d) * Math.cos(phi), Math.cos(d) - Math.sin(phi) * Math.sin(next));
    return [next / rad, lng + delta / rad];
  });
}

export function mapShapes(fences) {
  const multiple = fences.length > 1;
  return fences.map(f => {
    const points = f.vertices || circlePoints(f.center, f.radius);
    return { color: fenceColor(f.policy, multiple), points: points.map(point => project(toBaidu(point))) };
  });
}

// Injected into the new Baidu tab. Keep this function self-contained.
export function drawOnBaidu(shapes) {
  if (location.origin !== "https://map.baidu.com") return false;
  const { map, BMap } = window;
  if (!map?.addOverlay || !map.setViewport || !BMap?.Point || !map.getZoom?.()) return false;
  const items = shapes.map(({ points, color }) => ({ color, path: points.map(([x, y]) => new BMap.Point(x, y)) }));
  const bounds = items.flatMap(item => item.path);
  const pane = map.getRenderType?.() === "webgl" && BMap.Overlay && map.pointToPixel && map.getSize
    ? (map.getPanes?.()?.labelPane || map.getPanes?.()?.markerPane)
    : null;
  if (pane) {
    // WebGL building footprints/extrusions occlude native BMap.Polygon fills and strokes.
    // Draw in a DOM overlay pane above the WebGL canvas while staying below map controls.
    function FenceOverlay() {
      this._svg = null;
      this._els = [];
      this._onResize = null;
    }
    FenceOverlay.prototype = new BMap.Overlay();
    FenceOverlay.prototype.enableMassClear = false;
    FenceOverlay.prototype.initialize = function(targetMap) {
      this._map = targetMap;
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("data-workext-fences", "1");
      svg.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;overflow:visible;";
      this._els = items.map(({ color }) => {
        const el = document.createElementNS(ns, "polygon");
        el.setAttribute("fill", color);
        el.setAttribute("fill-opacity", "0.25");
        el.setAttribute("stroke", color);
        el.setAttribute("stroke-width", "4");
        el.setAttribute("stroke-opacity", "1");
        el.setAttribute("stroke-linejoin", "round");
        svg.appendChild(el);
        return el;
      });
      this._svg = svg;
      this._onResize = () => this.draw();
      targetMap.addEventListener?.("resize", this._onResize);
      pane.appendChild(svg);
      return svg;
    };
    FenceOverlay.prototype.draw = function() {
      const targetMap = this._map;
      if (!targetMap || !this._svg) return;
      const size = targetMap.getSize();
      const width = Math.max(1, size.width);
      const height = Math.max(1, size.height);
      this._svg.setAttribute("width", String(width));
      this._svg.setAttribute("height", String(height));
      this._svg.setAttribute("viewBox", "0 0 " + width + " " + height);
      items.forEach(({ path }, index) => {
        const pixels = path.map(pt => targetMap.pointToPixel(pt, { useRound: false }));
        const valid = pixels.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y));
        this._els[index].setAttribute("points", valid ? pixels.map(p => p.x.toFixed(2) + "," + p.y.toFixed(2)).join(" ") : "");
      });
    };
    const baseRemove = BMap.Overlay.prototype.remove;
    FenceOverlay.prototype.remove = function() {
      if (this._map && this._onResize) this._map.removeEventListener?.("resize", this._onResize);
      this._onResize = null;
      this._svg?.remove();
      this._svg = null;
      return baseRemove?.call(this);
    };
    const overlay = new FenceOverlay();
    map.addOverlay(overlay);
    map.setViewport(bounds, { margins: [60, 60, 60, 60], enableAnimation: false, noAnimation: true });
    overlay.draw();
    return true;
  }
  if (!BMap.Polygon) return false;
  for (const { path, color } of items) {
    const polygon = new BMap.Polygon(path, {
      strokeColor: color, fillColor: color, strokeWeight: 4, strokeOpacity: 1,
      fillOpacity: 0.25, enableMassClear: false
    });
    map.addOverlay(polygon);
  }
  map.setViewport(bounds, { margins: [60, 60, 60, 60], enableAnimation: false, noAnimation: true });
  return true;
}

export async function openBaidu(fences, signal) {
  const shapes = mapShapes(fences);
  const granted = await chrome.permissions.request({ origins: [BAIDU_ORIGIN] });
  if (!granted) throw new Error("请允许访问百度地图后再试。");
  signal.throwIfAborted();
  const sourceWindow = Number(new URLSearchParams(location.search).get("sourceWindow"));
  const tab = await chrome.tabs.create({ url: "https://map.baidu.com/", active: true, windowId: sourceWindow || undefined });
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (!current) throw new Error("百度地图标签页已关闭。");
    if (current.url?.startsWith("https://map.baidu.com/")) {
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, world: "MAIN", func: drawOnBaidu, args: [shapes]
      });
      if (injection?.result) return;
      if (injection?.result !== false) throw new Error("百度地图绘制失败，请重新打开地图。");
    }
    await new Promise(resolve => setTimeout(resolve, 600));
  }
  throw new Error("百度地图未就绪，请检查网络后重试。");
}
