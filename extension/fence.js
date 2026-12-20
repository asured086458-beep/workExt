const dps = [246, 242, 243, 244, 245];
const utf8 = new TextDecoder("utf-8", { fatal: true });

export function fenceColor(policy, multiple = false) {
  if (multiple) return policy === 1 ? "#1677ff" : "#eab308";
  return policy === 1 ? "#007768" : "#c43b27";
}

function check(ok, message = "围栏字段无效") {
  if (!ok) throw new Error(message);
}

function binary(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  check(bytes.length >= 10 && bytes[0] === 1, "二进制版本或帧头无效");
  const frame = { operation: bytes[1], created_at_ms: view.getBigUint64(2) };
  if (frame.operation === 2) {
    check(bytes.length === 10, "清空帧长度错误");
    return frame;
  }
  const length = bytes[12];
  check(frame.operation === 1 && length >= 1 && length <= 32, "操作码或 ID 长度无效");
  const id = bytes.subarray(13, 13 + length);
  check(id.length === length && id.every(b => b >= 32 && b <= 126), "围栏 ID 无效");
  let pos = 13 + length;
  const flags = bytes[pos++];
  check(flags === 0 || flags === 1, "启用标志无效");
  const fence = { fence_id: String.fromCharCode(...id), enabled: !!flags, inside_policy: bytes[pos++], shape: bytes[pos++] };
  const point = () => {
    const p = { lat_e7: view.getInt32(pos), lon_e7: view.getInt32(pos + 4) };
    pos += 8;
    return p;
  };
  if (fence.shape === 0) {
    check(pos + 12 === bytes.length, "圆形帧长度错误");
    fence.center = point();
    fence.radius_mm = view.getUint32(pos);
  } else {
    check(fence.shape === 1, "未知围栏形状");
    fence.vertex_count = bytes[pos++];
    check(fence.vertex_count >= 3 && fence.vertex_count <= 20 && pos + 8 * fence.vertex_count === bytes.length, "多边形帧长度或顶点数错误");
    fence.vertices = Array.from({ length: fence.vertex_count }, point);
  }
  return { ...frame, default_policy: bytes[10], fence_count: bytes[11], fences: [fence] };
}

function coordinate(p) {
  check(Number.isInteger(p?.lat_e7) && Math.abs(p.lat_e7) <= 900000000 &&
    Number.isInteger(p.lon_e7) && Math.abs(p.lon_e7) <= 1800000000, "坐标超出范围");
  return [p.lat_e7 / 1e7, p.lon_e7 / 1e7];
}

function decodeFrame(raw) {
  const value = raw?.trim();
  check(value && value !== "-" && value.length <= 16384, "数据缺失或长度异常");
  let json = value, frame;
  if (!value.startsWith("{")) {
    const encoded = value.replace(/\s/g, "");
    let bytes;
    if (/^(?:[a-f\d]{2})+$/i.test(encoded)) {
      bytes = Uint8Array.from(encoded.match(/../g), pair => parseInt(pair, 16));
    } else {
      try { bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)); }
      catch { throw new Error("Base64 或 hex 编码无效"); }
    }
    if (bytes[0] === 1) frame = binary(bytes);
    else {
      check(bytes.find(b => ![9, 10, 13, 32].includes(b)) === 123, "无法识别协议版本");
      try { json = utf8.decode(bytes); } catch { throw new Error("UTF-8 编码无效"); }
    }
  }
  const format = frame ? "二进制" : "JSON";
  if (!frame) {
    try { frame = JSON.parse(json); } catch { throw new Error("JSON 格式错误"); }
  }
  return { frame, format };
}

function validateFenceItem(f, defaultPolicy, format) {
  check(typeof f?.fence_id === "string" && f.fence_id.trim() && typeof f.enabled === "boolean");
  check([1, 2].includes(defaultPolicy) && [1, 2].includes(f.inside_policy), "围栏策略无效");
  const info = { id: f.fence_id, enabled: f.enabled, policy: f.inside_policy, format };
  if (f.shape === 0) {
    check(f.center, "缺少圆心坐标（center），无法绘制地图");
    check(Number.isInteger(f.radius_mm) && f.radius_mm > 0 && f.radius_mm <= 0xffffffff, "半径无效");
    return { ...info, center: coordinate(f.center), radius: f.radius_mm / 1000 };
  }
  check(f.shape === 1, "未知围栏形状");
  check(Array.isArray(f.vertices) && f.vertices.length, "缺少多边形顶点坐标（vertices），无法绘制地图");
  check(f.vertex_count === f.vertices.length &&
    f.vertex_count >= 3 && f.vertex_count <= 20, "多边形顶点数无效");
  const vertices = f.vertices.map(coordinate);
  check(new Set(vertices.map(String)).size === vertices.length, "多边形顶点重复");
  return { ...info, vertices };
}

function validateFrame({ frame, format }, allowMultiple = false) {
  if (format === "JSON") check(Number.isSafeInteger(frame.created_at_ms) && frame.created_at_ms >= 0, "时间戳无效");
  if (frame.operation === 2) {
    check(frame.fences === undefined && frame.fence_count === undefined, "清空槽包含围栏");
    return { clear: true, format };
  }
  check(frame.operation === 1 && Array.isArray(frame.fences) && frame.fences.length >= 1);
  if (allowMultiple) {
    check(frame.fence_count === frame.fences.length, "围栏数量与 fence_count 不一致");
    const items = [];
    for (const f of frame.fences) {
      const item = validateFenceItem(f, frame.default_policy, format);
      check(!items.some(existing => existing.id === item.id), "围栏 ID 重复");
      items.push(item);
    }
    return { items, format };
  }
  check(frame.fence_count === 1 && frame.fences.length === 1);
  return validateFenceItem(frame.fences[0], frame.default_policy, format);
}

export function decodeSlot(raw) {
  return validateFrame(decodeFrame(raw), false);
}

export function parseManualFence(raw) {
  let decoded = "";
  try {
    const data = decodeFrame(raw);
    decoded = JSON.stringify(data.frame, (_, v) => typeof v === "bigint" ? String(v) : v, 2);
    const result = validateFrame(data, true);
    if (result.clear) {
      return { decoded, fences: [], notice: "这是清空指令。" };
    }
    const fences = result.items
      .map((item, index) => ({ ...item, number: index + 1 }))
      .filter(item => item.enabled);
    if (!fences.length) {
      return { decoded, fences: [], notice: result.items.length > 1 ? "当前没有生效围栏。" : "该围栏未启用。" };
    }
    return { decoded, fences, notice: "" };
  } catch (error) {
    return { decoded, fences: [], notice: (decoded ? "已解码。" : "") + error.message + "。" };
  }
}

// Slots are a contiguous prefix. A gap cannot establish whether later data is stale.
export function parseFences(slots) {
  const fences = [];
  if (!slots?.some(Boolean)) return { fences, notice: "设备详情中未读取到围栏数据。" };
  for (const [index, dp] of dps.entries()) {
    try {
      const slot = decodeSlot(slots[index]);
      if (slot.clear) break;
      check(!fences.some(f => f.id === slot.id), "围栏 ID 重复");
      if (slot.enabled) fences.push({ ...slot, number: index + 1, dp });
    } catch (error) {
      return { fences, notice: "围栏 " + (index + 1) + "（DP " + dp + "）" + error.message + "，已停止读取后续槽位。" };
    }
  }
  return { fences, notice: fences.length ? "" : "当前没有生效围栏。" };
}
