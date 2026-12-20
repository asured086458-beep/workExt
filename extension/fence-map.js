import { openBaidu } from "./baidu-map.js";
import { fenceColor, parseFences, parseManualFence } from "./fence.js";

const $ = id => document.getElementById(id);
let dispose;

const example = {
  operation: 1, created_at_ms: 1797491014387, default_policy: 2, fence_count: 1,
  fences: [{
    fence_id: "DEMO-FENCE-001", enabled: true, inside_policy: 1, shape: 1, vertex_count: 4,
    vertices: [
      { lat_e7: 313373000, lon_e7: 1206709100 }, { lat_e7: 313373700, lon_e7: 1206713500 },
      { lat_e7: 313370500, lon_e7: 1206714500 }, { lat_e7: 313369500, lon_e7: 1206710400 }
    ], center: { lat_e7: 0, lon_e7: 0 }, radius_mm: 0
  }]
};

export function initFenceView() {
  const input = $("fenceRaw");
  const empty = { fences: [], notice: "" };
  const initial = { fences: [], notice: "查找设备后显示围栏，也可以手动解析数据。" };
  let device = initial, manual = empty;
  function show(isManual) {
    $("fenceManual").setAttribute("aria-pressed", String(isManual));
    $("fenceDevice").setAttribute("aria-pressed", String(!isManual));
    $("fenceEditor").hidden = !isManual;
    renderFenceMap(isManual ? manual : device);
  }
  function updateManual(result) {
    manual = result;
    $("fenceDecoded").hidden = !result.decoded;
    $("fenceDecoded").open = !!result.decoded && !result.fences.length;
    $("fenceJson").textContent = result.decoded || "";
    show(true);
  }
  $("fenceDevice").onclick = () => show(false);
  $("fenceManual").onclick = () => show(true);
  input.oninput = () => updateManual(empty);
  $("fenceExample").onclick = () => {
    input.value = btoa(JSON.stringify(example));
    updateManual(empty);
  };
  $("fenceClear").onclick = () => {
    input.value = "";
    updateManual(empty);
    input.focus();
  };
  $("fenceParse").onclick = () => {
    updateManual(input.value.trim() ? parseManualFence(input.value) : { fences: [], notice: "请粘贴围栏数据或填入示例。" });
    $(manual.fences.length ? "fenceMap" : "fenceNotice").scrollIntoView({ block: "nearest" });
  };
  show(false);
  return binding => {
    device = binding ? parseFences(binding.slots) : initial;
    if (binding || $("fenceEditor").hidden) show(false);
  };
}

function renderFenceMap({ fences, notice }) {
  dispose?.();
  dispose = null;
  $("fenceList").replaceChildren();
  $("fenceNotice").textContent = notice;
  const container = $("fenceMap");
  const launch = $("fenceBaidu");
  const hint = $("fenceHint");
  const fit = $("fenceFit");
  for (const el of [container, launch, hint, fit]) el.hidden = !fences.length;
  if (!fences.length) return;

  const map = L.map(container, { minZoom: 1, maxZoom: 23, zoomSnap: 0.25, scrollWheelZoom: false });
  map.attributionControl.setPrefix(false);
  L.control.scale({ imperial: false, maxWidth: 76 }).addTo(map);
  const group = L.featureGroup().addTo(map);
  const focus = layer => map.fitBounds(layer.getBounds(), { padding: [28, 28], animate: false });
  fit.onclick = () => focus(group);
  const multiple = fences.length > 1;
  for (const fence of fences) {
    const safe = fence.policy === 1;
    const style = { color: fenceColor(fence.policy, multiple), weight: 3, fillOpacity: 0.2 };
    const layer = fence.center ? L.circle(fence.center, { ...style, radius: fence.radius }) : L.polygon(fence.vertices, style);
    layer.addTo(group).bindTooltip(String(fence.number), { permanent: true, direction: "center", className: "fence-number" });
    const button = document.createElement("button");
    button.type = "button";
    button.style.borderLeftColor = style.color;
    const shape = fence.center ? "半径 " + fence.radius + " m" : fence.vertices.length + " 个顶点";
    button.textContent = fence.number + " · " + (safe ? "安全区" : "禁区") + " · " + shape + " · " + fence.format;
    const location = document.createElement("span");
    const point = fence.center || fence.vertices[0];
    location.textContent = (fence.center ? "圆心 " : "首点 ") + point.join(", ") + (fence.dp ? " · DP " + fence.dp : " · 手动解析");
    button.append(location);
    button.onclick = () => focus(layer);
    $("fenceList").append(button);
  }
  // Circles need an initial projection before Leaflet can compute their bounds.
  map.setView(fences[0].center || fences[0].vertices[0], 16);
  const resize = new ResizeObserver(() => {
    if (!container.clientWidth) return;
    map.invalidateSize();
    focus(group);
  });
  resize.observe(container);
  const controller = new AbortController();
  hint.textContent = "点击后将在百度地图新标签页绘制当前围栏，仅传递边界和颜色。";
  launch.disabled = false;
  launch.onclick = async () => {
    launch.disabled = true;
    hint.textContent = "正在打开百度地图，请保持侧栏和地图页打开…";
    try {
      await openBaidu(fences, controller.signal);
      if (!controller.signal.aborted) hint.textContent = "已在百度地图绘制围栏。刷新地图页后需重新绘制。";
    } catch (error) {
      if (!controller.signal.aborted) hint.textContent = error.message;
    } finally {
      if (!controller.signal.aborted) launch.disabled = false;
    }
  };
  dispose = () => {
    resize.disconnect();
    controller.abort();
    launch.onclick = fit.onclick = null;
    map.remove();
  };
}
