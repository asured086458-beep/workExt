import test from "node:test";
import assert from "node:assert/strict";
import {
  DATA_CENTERS, LOG_TIME_RANGES, TUYA_ORIGINS, TUYA_HOSTS,
  tuyaUrl, isTuyaUrl,
  normalizeActiveTab, normalizeTuyaPrefs, computeTimeRange, formatLocalDateTime, tuyaPage
} from "../extension/tuya.js";

// Serialize tuyaPage exactly like chrome.scripting.executeScript does to guarantee zero outer-scope leaks.
const serializedTuyaPage = new Function("return (" + tuyaPage.toString() + ")")();

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = !!init.bubbles;
    this.cancelable = !!init.cancelable;
    Object.assign(this, init);
  }
}

class FakeElement {
  constructor(tag, attrs = {}, text = "") {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.parentElement = null;
    this.hidden = false;
    this.disabled = false;
    this.readOnly = false;
    this.checked = false;
    this.type = "";
    this.placeholder = "";
    this._value = "";
    this._text = text;
    this.listeners = new Map();
    this.classes = new Set();
    this.classList = {
      add: (...names) => names.forEach(n => this.classes.add(n)),
      remove: (...names) => names.forEach(n => this.classes.delete(n)),
      contains: name => this.classes.has(name),
      [Symbol.iterator]: () => this.classes[Symbol.iterator]()
    };
    this._rect = null;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") v.split(/\s+/).filter(Boolean).forEach(c => this.classes.add(c));
      else if (k === "value") this._value = v;
      else if (k === "type") this.type = v;
      else if (k === "placeholder") this.placeholder = v;
      else if (k === "disabled") this.disabled = !!v;
      else if (k === "readOnly") this.readOnly = !!v;
      else if (k === "hidden") this.hidden = !!v;
      else if (k === "checked") this.checked = !!v;
      else if (k === "rect") this._rect = v;
      else this.attrs[k] = String(v);
    }
  }
  get value() { return this._value; }
  set value(v) { this._value = String(v); }
  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map(c => c.textContent).join("");
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get innerText() { return this.textContent; }
  get options() { return this.children.filter(c => c.tagName === "OPTION"); }
  append(...nodes) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
    return this;
  }
  getAttribute(name) { return this.attrs[name] ?? null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatchEvent(event) {
    event.target ||= this;
    for (const fn of this.listeners.get(event.type) || []) fn(event);
    if (event.bubbles && this.parentElement) this.parentElement.dispatchEvent(event);
    return true;
  }
  focus() { globalThis.document.activeElement = this; }
  click() {
    if (this.tagName === "INPUT" && this.type === "radio") this.checked = true;
    this.dispatchEvent(new FakeEvent("click", { bubbles: true }));
  }
  getClientRects() { return this.hidden ? [] : [this.getBoundingClientRect()]; }
  getBoundingClientRect() { return this._rect || { left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30 }; }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  matches(selectorList) {
    return selectorList.split(",").some(sel => matchSimpleChain(this, sel.trim()));
  }
  closest(selectorList) {
    let cur = this;
    while (cur) {
      if (cur.matches(selectorList)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(selectorList) {
    const out = [];
    const walk = node => {
      for (const child of node.children) {
        if (child.matches(selectorList)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selectorList) { return this.querySelectorAll(selectorList)[0] || null; }
}

function matchSingle(el, part) {
  let rest = part;
  const notMatches = [...rest.matchAll(/:not\(([^)]+)\)/g)];
  for (const m of notMatches) {
    if (matchSingle(el, m[1])) return false;
    rest = rest.replace(m[0], "");
  }
  if (rest.includes(":checked")) {
    if (!el.checked) return false;
    rest = rest.replace(":checked", "");
  }
  if (rest.includes(":disabled")) {
    if (!el.disabled) return false;
    rest = rest.replace(":disabled", "");
  }
  const attrMatches = [...rest.matchAll(/\[([^=\]*]+)(?:(\*?)=["']?([^"'\]]*)["']?)?\]/g)];
  for (const m of attrMatches) {
    const [, attr, op, val] = m;
    const actual = attr === "type" ? el.type : attr === "hidden" ? (el.hidden ? "" : null) : attr === "class" ? [...el.classes].join(" ") : el.getAttribute(attr);
    if (val === undefined) {
      if (actual === null) return false;
    } else if (op === "*") {
      if (!String(actual || "").includes(val)) return false;
    } else if (actual !== val) return false;
    rest = rest.replace(m[0], "");
  }
  const classes = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map(m => m[1]);
  for (const cls of classes) {
    if (!el.classes.has(cls)) return false;
    rest = rest.replace("." + cls, "");
  }
  const tag = rest.trim();
  if (tag && tag !== "*" && el.tagName !== tag.toUpperCase()) return false;
  return true;
}

function matchSimpleChain(el, selector) {
  const parts = selector.split(/\s+/).filter(Boolean);
  if (!parts.length || !matchSingle(el, parts.at(-1))) return false;
  let idx = parts.length - 2;
  let cur = el.parentElement;
  while (idx >= 0 && cur) {
    if (matchSingle(cur, parts[idx])) idx--;
    cur = cur.parentElement;
  }
  return idx < 0;
}

function withDom(t, { hostname = "platform.tuya.com", pathname = "/device/device", root }) {
  const saved = {
    location: globalThis.location,
    document: globalThis.document,
    window: globalThis.window,
    getComputedStyle: globalThis.getComputedStyle,
    MouseEvent: globalThis.MouseEvent,
    KeyboardEvent: globalThis.KeyboardEvent,
    PointerEvent: globalThis.PointerEvent,
    InputEvent: globalThis.InputEvent,
    Event: globalThis.Event
  };
  globalThis.location = { hostname, pathname };
  globalThis.document = {
    body: root,
    activeElement: null,
    querySelectorAll: sel => root.querySelectorAll(sel),
    querySelector: sel => root.querySelector(sel)
  };
  globalThis.window = {};
  globalThis.getComputedStyle = () => ({ display: "block", visibility: "visible", opacity: "1" });
  globalThis.MouseEvent = FakeEvent;
  globalThis.KeyboardEvent = FakeEvent;
  globalThis.PointerEvent = FakeEvent;
  globalThis.InputEvent = FakeEvent;
  globalThis.Event = FakeEvent;
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
}

test("主 Tab 与 TUYA 偏好默认及归一化逻辑", () => {
  assert.equal(normalizeActiveTab(undefined), "jira");
  assert.equal(normalizeActiveTab("jira"), "jira");
  assert.equal(normalizeActiveTab("tuya"), "tuya");
  assert.equal(normalizeActiveTab("other"), "jira");

  const defaults = { deviceCenter: "CN", logCenter: "CN", page: "device", timeRange: "24h" };
  assert.deepEqual(normalizeTuyaPrefs(null), defaults);
  assert.deepEqual(normalizeTuyaPrefs({ dataCenter: "EU", timeRange: "7d" }),
    { deviceCenter: "EU", logCenter: "EU", timeRange: "7d", page: "device" });
  assert.deepEqual(normalizeTuyaPrefs({ dataCenter: "INVALID", page: "unknown", timeRange: "999d" }), defaults);
  assert.deepEqual(normalizeTuyaPrefs({ deviceCenter: "WE", logCenter: "invalid", page: "log", deviceId: "private" }),
    { ...defaults, deviceCenter: "WE", page: "log" });
  const expectedOrigins = {
    CN: "https://platform.tuya.com",
    US: "https://us.platform.tuya.com",
    UE: "https://ue.platform.tuya.com",
    EU: "https://eu.platform.tuya.com",
    WE: "https://we.platform.tuya.com",
    IN: "https://india.platform.tuya.com",
    SG: "https://sg.platform.tuya.com"
  };
  for (const [id, origin] of Object.entries(expectedOrigins)) {
    assert.equal(tuyaUrl(id, "device"), origin + "/device/device");
    assert.equal(tuyaUrl(id, "log"), origin + "/device/log");
    assert.equal(isTuyaUrl(origin + "/device/device"), true);
  }
  assert.equal(TUYA_ORIGINS.length, 7);
  assert.equal(TUYA_HOSTS.length, 7);
  assert.equal(isTuyaUrl("https://auth.tuya.com/login"), false);
  assert.equal(isTuyaUrl("http://platform.tuya.com/device/device"), false);
});

test("快捷时间段计算正确覆盖跨午夜与跨年边界", () => {
  const now = new Date(2026, 0, 1, 0, 10, 5); // 2026-01-01 00:10:05
  assert.equal(formatLocalDateTime(now), "2026-01-01 00:10:05");
  assert.equal(formatLocalDateTime(now, { separator: "/", includeSeconds: false }), "2026/01/01 00:10");

  const r15m = computeTimeRange("15m", now);
  assert.equal(r15m.startText, "2025-12-31 23:55:05");
  assert.equal(r15m.endText, "2026-01-01 00:10:05");

  const rToday = computeTimeRange("today", now);
  assert.equal(rToday.startText, "2026-01-01 00:00:00");
  assert.equal(rToday.endText, "2026-01-01 00:10:05");

  const r7d = computeTimeRange("7d", now);
  assert.equal(r7d.startText, "2025-12-25 00:10:05");
  assert.equal(r7d.startDate, "2025-12-25");
  assert.equal(r7d.endDate, "2026-01-01");
  assert.equal(LOG_TIME_RANGES.length, 7);
});

test("tuyaPage 正确检测未登录跳转与登录表单", async t => {
  const root = new FakeElement("body");
  withDom(t, { hostname: "us.platform.tuya.com", pathname: "/device/device", root });
  assert.deepEqual(await serializedTuyaPage({ mode: "searchDevice", uuid: "test", allowedHosts: TUYA_HOSTS }), { waiting: true });

  withDom(t, { hostname: "auth.tuya.com", pathname: "/login", root });
  assert.deepEqual(await serializedTuyaPage({ mode: "searchDevice", uuid: "test", allowedHosts: TUYA_HOSTS }), { loginRequired: true });

  globalThis.location = { hostname: "india.platform.tuya.com", pathname: "/device/device" };
  root.append(new FakeElement("input", { type: "password" }));
  assert.deepEqual(await serializedTuyaPage({ mode: "searchDevice", uuid: "test", allowedHosts: TUYA_HOSTS }), { loginRequired: true });
});

test("tuyaPage 选择数据中心支持 AntD 下拉切换、已选中检测、表格忽略与缺失报错", async t => {
  const root = new FakeElement("body");
  // Table row mentioning a data center must be ignored.
  const tbody = new FakeElement("tbody").append(new FakeElement("tr").append(new FakeElement("td", {}, "美西数据中心")));
  const select = new FakeElement("div", { class: "ant-select" });
  const selector = new FakeElement("div", { class: "ant-select-selector" }, "中国数据中心");
  select.append(selector);
  const dropdown = new FakeElement("div", { class: "ant-select-dropdown ant-select-dropdown-hidden" });
  for (const label of ["中国数据中心", "美西数据中心", "中欧数据中心"]) {
    const opt = new FakeElement("div", { class: "ant-select-item-option", role: "option" }, label);
    opt.addEventListener("click", () => {
      selector.textContent = label;
      dropdown.classList.add("ant-select-dropdown-hidden");
    });
    dropdown.append(opt);
  }
  selector.addEventListener("mousedown", () => dropdown.classList.remove("ant-select-dropdown-hidden"));
  root.append(tbody, select, dropdown);
  withDom(t, { root });

  const already = await serializedTuyaPage({ mode: "selectDataCenter", dataCenter: DATA_CENTERS[0], allDataCenters: DATA_CENTERS });
  assert.equal(already.done, true);
  assert.equal(already.alreadySelected, true);

  const switched = await serializedTuyaPage({ mode: "selectDataCenter", dataCenter: DATA_CENTERS[3], allDataCenters: DATA_CENTERS });
  assert.equal(switched.done, true);
  assert.equal(switched.switched, true);
  assert.equal(selector.textContent, "中欧数据中心");

  const missing = await serializedTuyaPage({ mode: "selectDataCenter", dataCenter: DATA_CENTERS[5], allDataCenters: DATA_CENTERS });
  assert.match(missing.error, /未在数据中心下拉列表中找到「印度数据中心」/);
});

test("域名与页面地区冲突时，切换只触发一次，未确认前不写入查询条件", async t => {
  const selector = new FakeElement("div", { class: "ant-select-selector" }, "美西数据中心");
  const region = new FakeElement("div", { class: "ant-select region-select" }).append(selector);
  const cn = new FakeElement("div", { class: "ant-select-item-option" }, "中国数据中心");
  const input = new FakeElement("input", { placeholder: "请输入设备ID" });
  const search = new FakeElement("button", {}, "搜索");
  let selections = 0;
  cn.addEventListener("click", () => selections++);
  search.addEventListener("click", () => assert.fail("不能跨区搜索"));
  withDom(t, { root: new FakeElement("body").append(region, cn, input, search) });
  const args = { dataCenter: DATA_CENTERS[0], allDataCenters: DATA_CENTERS };
  const switched = await serializedTuyaPage({ ...args, mode: "searchDevice", uuid: "uuid1234" });
  assert.ok(switched.waiting && switched.switched);
  const pending = await serializedTuyaPage({ ...args, waitForSwitch: true, mode: "searchLog", deviceId: "test" });
  assert.ok(pending.waiting);
  assert.match(pending.reason, /中国数据中心/);
  assert.equal(selections, 1);
  assert.equal(input.value, "");
});

test("设备列表加载中不搜索，旧列表不变时仅重试一次并提示核对", async t => {
  const input = new FakeElement("input");
  const wrapper = new FakeElement("div", { class: "ant-input-affix-wrapper" }).append(new FakeElement("span", {}, "生产UUID："), input);
  const table = new FakeElement("table", { class: "ant-spin-spinning" }).append(
    new FakeElement("thead").append(new FakeElement("th", {}, "生产UUID")),
    new FakeElement("tbody").append(new FakeElement("tr").append(new FakeElement("td", {}, "uuid****9999")))
  );
  const search = new FakeElement("button", {}, "搜索");
  let clicks = 0;
  search.addEventListener("click", () => clicks++);
  withDom(t, { root: new FakeElement("body").append(wrapper, search, table) });
  const args = { mode: "searchDevice", uuid: "uuid1234" };
  assert.ok((await serializedTuyaPage(args)).waiting);
  assert.equal(clicks, 0);
  table.classList.remove("ant-spin-spinning");
  const result = await serializedTuyaPage(args);
  assert.equal(result.searched, false);
  assert.match(result.reason, /未能确认/);
  assert.equal(clicks, 2);
});

test("tuyaPage 设备查找在生产UUID与设备 ID 之间双向切换并搜索", async t => {
  const root = new FakeElement("body");
  const firmwareInput = new FakeElement("input", { type: "text", placeholder: "固件版本" });
  const wrapper = new FakeElement("div", { class: "ant-input-affix-wrapper" });
  const prefix = new FakeElement("span", { class: "ant-input-prefix" }, "设备ID：");
  const searchInput = new FakeElement("input", { type: "text", placeholder: "请输入" });
  wrapper.append(prefix, searchInput);

  const popover = new FakeElement("div", { class: "ant-popover ant-popover-hidden" });
  for (const typeName of ["设备ID", "设备名称", "生产UUID", "产品ID", "模组SN码", "设备SN码", "设备MAC地址"]) {
    const radioLabel = new FakeElement("label", { class: "ant-radio-wrapper" });
    const radio = new FakeElement("input", { type: "radio", checked: typeName === "设备ID" });
    radioLabel.append(radio, new FakeElement("span", {}, typeName));
    radioLabel.addEventListener("click", () => {
      radio.checked = true;
      prefix.textContent = typeName + "：";
    });
    popover.append(radioLabel);
  }
  searchInput.addEventListener("click", () => popover.classList.remove("ant-popover-hidden"));

  let inputEvents = 0;
  let searchedValue = "";
  searchInput.addEventListener("input", () => { inputEvents++; });
  const searchBtn = new FakeElement("button", {}, "搜索");
  searchBtn.addEventListener("click", () => { searchedValue = prefix.textContent + searchInput.value; });

  root.append(firmwareInput, wrapper, popover, searchBtn);
  withDom(t, { root });

  const res = await serializedTuyaPage({ mode: "searchDevice", uuid: "uuideaf862b16bc7bd8d" });
  assert.equal(res.done, true);
  assert.equal(res.uuidTypeSelected, true);
  assert.equal(res.searched, true);
  assert.equal(prefix.textContent, "生产UUID：");
  assert.equal(searchInput.value, "uuideaf862b16bc7bd8d");
  assert.equal(firmwareInput.value, "");
  assert.ok(inputEvents >= 1);
  assert.equal(searchedValue, "生产UUID：uuideaf862b16bc7bd8d");

  const byId = await serializedTuyaPage({ mode: "searchDevice", deviceId: " dev-A12 " });
  assert.equal(byId.deviceIdTypeSelected, true);
  assert.equal(byId.searched, true);
  assert.equal(searchedValue, "设备ID：dev-A12");
  assert.equal(firmwareInput.value, "");
});

test("tuyaPage 统一搜索容器内含单选面板且非 AntD 类名时不会误判，仍能切换生产UUID", async t => {
  const root = new FakeElement("body");
  // Unified container wrapping BOTH the prefix/input bar AND the radio panel below it (no .ant-radio-wrapper class).
  const unified = new FakeElement("div", { class: "custom-search-box", rect: { left: 20, top: 200, right: 400, bottom: 300, width: 380, height: 100 } });
  const topRow = new FakeElement("div", { class: "input-bar", rect: { left: 20, top: 200, right: 400, bottom: 232, width: 380, height: 32 } });
  const prefix = new FakeElement("span", { class: "label-prefix", rect: { left: 24, top: 204, right: 80, bottom: 228, width: 56, height: 24 } }, "设备ID：");
  const searchInput = new FakeElement("input", { type: "text", rect: { left: 84, top: 202, right: 390, bottom: 230, width: 306, height: 28 } });
  topRow.append(prefix, searchInput);

  // Panel is ALREADY mounted inside unified wrapper (just below input, non-AntD classes).
  const panel = new FakeElement("div", { class: "custom-panel-active", hidden: true, rect: { left: 20, top: 234, right: 400, bottom: 300, width: 380, height: 66 } });
  const radios = {};
  for (const typeName of ["设备ID", "设备名称", "生产UUID", "产品ID"]) {
    const label = new FakeElement("label", { class: "custom-option", rect: { left: 30, top: 245, right: 110, bottom: 265, width: 80, height: 20 } });
    const radio = new FakeElement("input", { type: "radio", checked: typeName === "设备ID", rect: { left: 30, top: 248, right: 44, bottom: 262, width: 14, height: 14 } });
    const txt = new FakeElement("span", { rect: { left: 48, top: 245, right: 110, bottom: 265, width: 62, height: 20 } }, typeName);
    label.append(radio, txt);
    // Simulate a component that only switches when the <input type="radio"> itself receives click/change.
    radio.addEventListener("change", () => {
      for (const [name, r] of Object.entries(radios)) r.checked = name === typeName;
      prefix.textContent = typeName + "：";
    });
    radios[typeName] = radio;
    panel.append(label);
  }
  searchInput.addEventListener("click", () => { panel.hidden = false; });
  unified.append(topRow, panel);

  let query = "";
  const searchBtn = new FakeElement("button", { rect: { left: 410, top: 200, right: 470, bottom: 232, width: 60, height: 32 } }, "搜索");
  searchBtn.addEventListener("click", () => { query = prefix.textContent + searchInput.value; });
  root.append(unified, searchBtn);
  withDom(t, { root });

  const res = await serializedTuyaPage({ mode: "searchDevice", uuid: "uuideef4d12daf71da9a" });
  assert.equal(res.done, true);
  assert.equal(res.uuidTypeSelected, true);
  assert.equal(res.searched, true);
  assert.equal(prefix.textContent, "生产UUID：");
  assert.equal(radios["生产UUID"].checked, true);
  assert.equal(query, "生产UUID：uuideef4d12daf71da9a");
});

test("tuyaPage 无法切换生产UUID时诚实返回 uuidTypeSelected=false", async t => {
  const root = new FakeElement("body");
  const wrapper = new FakeElement("div", { class: "ant-input-affix-wrapper", rect: { left: 20, top: 200, right: 400, bottom: 232, width: 380, height: 32 } });
  const prefix = new FakeElement("span", { rect: { left: 24, top: 204, right: 80, bottom: 228, width: 56, height: 24 } }, "设备ID：");
  const searchInput = new FakeElement("input", { type: "text", rect: { left: 84, top: 202, right: 390, bottom: 230, width: 306, height: 28 } });
  wrapper.append(prefix, searchInput);
  // Broken radio option that ignores clicks; popover wrapper has "active" in class name.
  const panel = new FakeElement("div", { class: "popover-active", rect: { left: 20, top: 240, right: 400, bottom: 300, width: 380, height: 60 } });
  panel.append(new FakeElement("div", { class: "custom-item", rect: { left: 30, top: 250, right: 110, bottom: 270, width: 80, height: 20 } }, "生产UUID"));
  const searchBtn = new FakeElement("button", { rect: { left: 410, top: 200, right: 470, bottom: 232, width: 60, height: 32 } }, "搜索");
  root.append(wrapper, panel, searchBtn);
  withDom(t, { root });

  const res = await serializedTuyaPage({ mode: "searchDevice", uuid: "uuideef4d12daf71da9a" });
  assert.equal(res.done, true);
  assert.equal(res.uuidTypeSelected, false);
  assert.equal(res.searched, false);
});

test("tuyaPage 兼容 ant-dropdown-trigger 前缀与页面多个生产UUID节点择优切换", async t => {
  const root = new FakeElement("body");
  // Decoy radio elsewhere on page (unrelated, no sibling search labels, far away) + table header th.
  const decoy = new FakeElement("label", { class: "ant-radio-wrapper", rect: { left: 800, top: 600, right: 880, bottom: 620, width: 80, height: 20 } });
  const decoyRadio = new FakeElement("input", { type: "radio", value: "decoy" });
  decoy.append(decoyRadio, new FakeElement("span", {}, "生产UUID"));
  const thead = new FakeElement("thead").append(new FakeElement("tr").append(new FakeElement("th", {}, "生产UUID")));

  // Actual AntD Dropdown trigger wrapping prefix + input.
  const wrapper = new FakeElement("span", { class: "ant-input-affix-wrapper ant-dropdown-trigger", rect: { left: 20, top: 200, right: 400, bottom: 232, width: 380, height: 32 } });
  const prefix = new FakeElement("span", { class: "ant-input-prefix", rect: { left: 24, top: 204, right: 80, bottom: 228, width: 56, height: 24 } }, "设备ID：");
  const searchInput = new FakeElement("input", { type: "text", rect: { left: 84, top: 202, right: 390, bottom: 230, width: 306, height: 28 } });
  wrapper.append(prefix, searchInput);

  const radioGroup = new FakeElement("div", { class: "ant-radio-group", hidden: true, rect: { left: 20, top: 238, right: 400, bottom: 300, width: 380, height: 62 } });
  let selectedType = "设备ID";
  for (const typeName of ["设备ID", "设备名称", "生产UUID", "产品ID"]) {
    const label = new FakeElement("label", { class: "ant-radio-wrapper", rect: { left: 30, top: 245, right: 110, bottom: 265, width: 80, height: 20 } });
    const radio = new FakeElement("input", { type: "radio", value: typeName, checked: typeName === "设备ID" });
    // Simulate a controlled React radio that updates via React onChange prop.
    radio.__reactProps$test = {
      onChange() {
        selectedType = typeName;
        radio.checked = true;
        prefix.textContent = typeName + "：";
      }
    };
    // Simulate React controlled reset on raw click if onChange wasn't triggered.
    radio.addEventListener("click", () => { if (selectedType !== typeName) radio.checked = false; });
    label.append(radio, new FakeElement("span", {}, typeName));
    radioGroup.append(label);
  }
  searchInput.addEventListener("click", () => { radioGroup.hidden = false; });

  let searched = "";
  const searchBtn = new FakeElement("button", { rect: { left: 410, top: 200, right: 470, bottom: 232, width: 60, height: 32 } }, "搜索");
  searchBtn.addEventListener("click", () => { searched = prefix.textContent + searchInput.value; });
  root.append(decoy, thead, wrapper, radioGroup, searchBtn);
  withDom(t, { root });

  const res = await serializedTuyaPage({ mode: "searchDevice", uuid: "uuideef4d12daf71da9a" });
  assert.equal(res.done, true);
  assert.equal(res.uuidTypeSelected, true);
  assert.equal(res.searched, true);
  assert.equal(decoyRadio.checked, false);
  assert.equal(selectedType, "生产UUID");
  assert.equal(searched, "生产UUID：uuideef4d12daf71da9a");
});

test("Log 自动填写设备 ID，时间选择清空输入时再次填入并触发事件", async t => {
  const product = new FakeElement("input", { placeholder: "产品 ID" });
  const input = new FakeElement("input", { placeholder: "请输入设备 ID" });
  const range = new FakeElement("button", {}, "今天");
  const search = new FakeElement("button", {}, "查询");
  const values = [];
  input.addEventListener("input", () => values.push(input.value));
  range.addEventListener("click", () => { input.value = ""; });
  search.addEventListener("click", () => values.push("search:" + input.value));
  withDom(t, { pathname: "/device/log", root: new FakeElement("body").append(product, input, range, search) });
  const res = await serializedTuyaPage({ mode: "searchLog", deviceId: " dev-A ", timeRange: computeTimeRange("today") });
  assert.equal(res.deviceIdApplied, true);
  assert.equal(res.searched, true);
  assert.equal(product.value, "");
  assert.deepEqual(values, ["dev-A", "dev-A", "search:dev-A"]);
});

test("Log 未识别设备 ID 或页面拒绝输入时不搜索", async t => {
  const search = new FakeElement("button", {}, "查询");
  const root = new FakeElement("body").append(new FakeElement("input", { placeholder: "产品ID" }), search);
  let clicks = 0;
  search.addEventListener("click", () => clicks++);
  withDom(t, { pathname: "/device/log", root });
  const args = { mode: "searchLog", deviceId: "dev-B", timeRange: computeTimeRange("24h") };
  assert.equal((await serializedTuyaPage(args)).waiting, true);
  const input = new FakeElement("input", { name: "deviceId" });
  input.addEventListener("change", () => { input.value = ""; });
  root.append(input);
  assert.equal((await serializedTuyaPage(args)).searched, false);
  root.append(new FakeElement("input", { "aria-label": "Device ID" }));
  assert.equal((await serializedTuyaPage(args)).waiting, true);
  assert.equal(clicks, 0);
});

test("Log 时间被页面回滚时，即使开始时间正确也不能按旧结束时间搜索", async t => {
  const range = computeTimeRange("1h", new Date(2026, 11, 18, 22, 30, 15));
  const picker = new FakeElement("div", { class: "ant-picker ant-picker-range" });
  const start = new FakeElement("input", { placeholder: "开始日期", value: "2026-12-12  22:00:00" });
  const end = new FakeElement("input", { placeholder: "结束日期", value: "2026-12-18  22:00:00" });
  picker.append(start, end);
  const search = new FakeElement("button", {}, "搜索");
  search.addEventListener("click", () => assert.fail("不应按错误的时间段查询"));
  end.addEventListener("change", () => { end.value = "2026-12-18  22:00:00"; });
  withDom(t, { pathname: "/device/log", root: new FakeElement("body").append(picker, search) });
  const result = await serializedTuyaPage({ mode: "searchLog", timeRange: range });
  assert.equal(start.value, "2026-12-18  21:30:15");
  assert.equal(result.searched, false);
  assert.equal(result.timeApplied, false);
  assert.match(result.error, /未能确认/);
});

test("Log 搜索按钮先于时间控件出现时等待加载", async t => {
  const search = new FakeElement("button", {}, "查询");
  search.addEventListener("click", () => assert.fail("不应提前搜索"));
  withDom(t, { pathname: "/device/log", root: new FakeElement("body").append(search) });
  const result = await serializedTuyaPage({ mode: "searchLog", timeRange: computeTimeRange("15m") });
  assert.equal(result.waiting, true);
});

test("tuyaPage Log 查看支持快捷按钮、弹窗预设及 RangePicker 起止输入", async t => {
  // Case 1: Direct quick time preset buttons on page.
  const root1 = new FakeElement("body");
  let selectedPreset = "";
  let searched = 0;
  for (const label of ["最近1小时", "今天", "近7天"]) {
    const radio = new FakeElement("label", { class: "ant-radio-button-wrapper" }, label);
    radio.addEventListener("click", () => { selectedPreset = label; });
    root1.append(radio);
  }
  const btn1 = new FakeElement("button", {}, "搜索");
  btn1.addEventListener("click", () => { searched++; });
  root1.append(btn1);
  withDom(t, { pathname: "/device/log", root: root1 });

  const range7d = computeTimeRange("7d", new Date(2026, 11, 18, 22, 0, 0));
  const res1 = await serializedTuyaPage({ mode: "searchLog", timeRange: range7d, allDataCenters: DATA_CENTERS });
  assert.equal(res1.done, true);
  assert.equal(res1.timeApplied, true);
  assert.equal(res1.method, "preset");
  assert.equal(res1.searched, true);
  assert.equal(selectedPreset, "近7天");
  assert.equal(searched, 1);

  // Case 2: AntD RangePicker with direct start/end inputs & OK button.
  const root2 = new FakeElement("body");
  const picker = new FakeElement("div", { class: "ant-picker ant-picker-range" });
  const startInput = new FakeElement("input", { type: "text", placeholder: "开始时间", value: "2026/12/18 00:00" });
  const endInput = new FakeElement("input", { type: "text", placeholder: "结束时间", value: "2026/12/18 12:00" });
  picker.append(startInput, endInput);
  const popup = new FakeElement("div", { class: "ant-picker-dropdown ant-picker-dropdown-hidden" });
  const okWrap = new FakeElement("div", { class: "ant-picker-ok" });
  let confirmed = 0;
  const okBtn = new FakeElement("button", {}, "确定");
  okBtn.addEventListener("click", () => { confirmed++; popup.classList.add("ant-picker-dropdown-hidden"); });
  okWrap.append(okBtn);
  popup.append(okWrap);
  startInput.addEventListener("click", () => popup.classList.remove("ant-picker-dropdown-hidden"));
  let queried = 0;
  const queryBtn = new FakeElement("button", {}, "查询");
  queryBtn.addEventListener("click", () => { queried++; });
  root2.append(picker, popup, queryBtn);
  withDom(t, { pathname: "/device/log", root: root2 });

  const range1h = computeTimeRange("1h", new Date(2026, 11, 18, 22, 30, 15));
  const res2 = await serializedTuyaPage({ mode: "searchLog", timeRange: range1h, allDataCenters: DATA_CENTERS });
  assert.equal(res2.done, true);
  assert.equal(res2.timeApplied, true);
  assert.equal(res2.method, "range-input");
  assert.equal(res2.searched, true);
  assert.equal(startInput.value, "2026/12/18 21:30");
  assert.equal(endInput.value, "2026/12/18 22:30");
  assert.equal(confirmed, 1);
  assert.equal(queried, 1);
});
