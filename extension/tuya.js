export const DATA_CENTERS = [
  { id: "CN", label: "中国数据中心", origin: "https://platform.tuya.com", aliases: ["中国数据中心", "中国大陆数据中心", "中国区", "China Data Center"] },
  { id: "US", label: "美西数据中心", origin: "https://us.platform.tuya.com", aliases: ["美西数据中心", "美国西部数据中心", "美西", "Western America Data Center"] },
  { id: "UE", label: "美东数据中心", origin: "https://ue.platform.tuya.com", aliases: ["美东数据中心", "美国东部数据中心", "美东", "Eastern America Data Center"] },
  { id: "EU", label: "中欧数据中心", origin: "https://eu.platform.tuya.com", aliases: ["中欧数据中心", "欧洲中部数据中心", "中欧", "Central Europe Data Center"] },
  { id: "WE", label: "西欧数据中心", origin: "https://we.platform.tuya.com", aliases: ["西欧数据中心", "欧洲西部数据中心", "西欧", "Western Europe Data Center"] },
  { id: "IN", label: "印度数据中心", origin: "https://india.platform.tuya.com", aliases: ["印度数据中心", "印度", "India Data Center"] },
  { id: "SG", label: "新加坡数据中心", origin: "https://sg.platform.tuya.com", aliases: ["新加坡数据中心", "新加坡", "Singapore Data Center"] }
];

export const TUYA_ORIGINS = DATA_CENTERS.map(item => item.origin + "/*");
export const TUYA_HOSTS = DATA_CENTERS.map(item => new URL(item.origin).hostname);
export const TUYA_PATHS = { device: "/device/device", log: "/device/log" };

export function tuyaDataCenter(id) {
  return DATA_CENTERS.find(item => item.id === id) || DATA_CENTERS[0];
}

export function tuyaUrl(dataCenterId, kind) {
  const dc = tuyaDataCenter(dataCenterId);
  const path = TUYA_PATHS[kind];
  if (!path) throw new Error("未知的 Tuya 页面类型。");
  return dc.origin + path;
}

export function isTuyaUrl(raw) {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && TUYA_HOSTS.includes(parsed.hostname);
  } catch {
    return false;
  }
}

export const LOG_TIME_RANGES = [
  { id: "15m", label: "近 15 分钟", ms: 15 * 60 * 1000, aliases: ["最近15分钟", "近15分钟", "15分钟", "近15分", "Last 15 minutes", "15m"] },
  { id: "1h", label: "近 1 小时", ms: 60 * 60 * 1000, aliases: ["最近1小时", "近1小时", "1小时", "最近1h", "近1h", "Last 1 hour", "1h"] },
  { id: "6h", label: "近 6 小时", ms: 6 * 60 * 60 * 1000, aliases: ["最近6小时", "近6小时", "6小时", "最近6h", "近6h", "Last 6 hours", "6h"] },
  { id: "24h", label: "近 24 小时", ms: 24 * 60 * 60 * 1000, aliases: ["最近24小时", "近24小时", "24小时", "最近1天", "近1天", "近一天", "最近一天", "Last 24 hours", "Last 1 day"] },
  { id: "today", label: "今天", today: true, aliases: ["今天", "今日", "本日", "当天", "Today"] },
  { id: "3d", label: "近 3 天", ms: 3 * 24 * 60 * 60 * 1000, aliases: ["最近3天", "近3天", "3天", "近三天", "最近三天", "Last 3 days"] },
  { id: "7d", label: "近 7 天", ms: 7 * 24 * 60 * 60 * 1000, aliases: ["最近7天", "近7天", "7天", "近七天", "最近七天", "近一周", "最近一周", "Last 7 days"] }
];

export const defaultTuyaPrefs = { deviceCenter: "CN", logCenter: "CN", timeRange: "24h", page: "device" };

export function normalizeActiveTab(value) {
  return value === "tuya" ? "tuya" : "jira";
}

export function normalizeTuyaPrefs(saved) {
  // Older versions stored one shared data center.
  const deviceCenter = tuyaDataCenter(saved?.deviceCenter ?? saved?.dataCenter).id;
  const logCenter = tuyaDataCenter(saved?.logCenter ?? saved?.dataCenter).id;
  const timeRange = LOG_TIME_RANGES.some(item => item.id === saved?.timeRange)
    ? saved.timeRange
    : defaultTuyaPrefs.timeRange;
  const page = saved?.page === "log" ? "log" : "device";
  return { deviceCenter, logCenter, timeRange, page };
}

export function formatLocalDateTime(date, { separator = "-", includeTime = true, includeSeconds = true } = {}) {
  const pad = n => String(n).padStart(2, "0");
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join(separator);
  if (!includeTime) return day;
  const time = includeSeconds
    ? [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join(":")
    : [pad(date.getHours()), pad(date.getMinutes())].join(":");
  return day + " " + time;
}

export function computeTimeRange(presetId, now = new Date()) {
  const preset = LOG_TIME_RANGES.find(item => item.id === presetId) || LOG_TIME_RANGES.find(item => item.id === defaultTuyaPrefs.timeRange);
  const end = new Date(now.getTime());
  const start = preset.today
    ? new Date(end.getFullYear(), end.getMonth(), end.getDate(), 0, 0, 0, 0)
    : new Date(end.getTime() - preset.ms);
  return {
    id: preset.id,
    label: preset.label,
    aliases: preset.aliases,
    start,
    end,
    startText: formatLocalDateTime(start),
    endText: formatLocalDateTime(end),
    startHM: formatLocalDateTime(start, { includeSeconds: false }),
    endHM: formatLocalDateTime(end, { includeSeconds: false }),
    startDate: formatLocalDateTime(start, { includeTime: false }),
    endDate: formatLocalDateTime(end, { includeTime: false })
  };
}

// Chrome serializes this function into the target tab's isolated world.
// Keep it completely self-contained without referencing module-level symbols.
export async function tuyaPage(request) {
  const allowedHosts = request.allowedHosts || [
    "platform.tuya.com", "us.platform.tuya.com", "ue.platform.tuya.com",
    "eu.platform.tuya.com", "we.platform.tuya.com", "india.platform.tuya.com", "sg.platform.tuya.com"
  ];
  if (!allowedHosts.includes(location.hostname) || /\/(?:login|signin|auth)(?:\/|$)/i.test(location.pathname)) {
    return { loginRequired: true };
  }

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const text = el => (el?.innerText || el?.textContent || "").trim();
  const norm = value => String(value || "").replace(/[\s:：()（）\-_/]/g, "").toLowerCase();
  const hiddenPopup = "[hidden], .ant-select-dropdown-hidden, .ant-dropdown-hidden, .ant-popover-hidden, .ant-picker-dropdown-hidden, .ty-select-dropdown-hidden";
  const visible = el => {
    if (!el || el.closest?.(hiddenPopup)) return false;
    if (typeof el.getClientRects === "function" && !el.getClientRects().length) return false;
    if (typeof el.getBoundingClientRect === "function") {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
    }
    if (typeof getComputedStyle === "function") {
      for (let cur = el; cur && (cur.nodeType === 1 || cur.tagName); cur = cur.parentElement) {
        const style = getComputedStyle(cur);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
        if ((style.overflow === "hidden" || style.overflowY === "hidden") && typeof cur.getBoundingClientRect === "function") {
          const r = cur.getBoundingClientRect();
          if (r.height <= 0 || r.width <= 0) return false;
        }
      }
    }
    return true;
  };
  const isDisabled = el => !el || !!el.disabled || el.getAttribute?.("aria-disabled") === "true" ||
    el.classList?.contains("ant-btn-disabled") || el.classList?.contains("ant-calendar-ok-btn-disabled");

  const triggerClick = el => {
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    const opts = { bubbles: true, cancelable: true, view: typeof window !== "undefined" ? window : undefined };
    if (typeof PointerEvent === "function") el.dispatchEvent(new PointerEvent("pointerdown", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    if (typeof PointerEvent === "function") el.dispatchEvent(new PointerEvent("pointerup", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.click();
  };

  const setNativeValue = (input, value) => {
    const proto = typeof HTMLTextAreaElement === "function" && input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : typeof HTMLInputElement === "function" ? HTMLInputElement.prototype : null;
    const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
    input.focus?.();
    if (setter) setter.call(input, value);
    else input.value = value;
    input._valueTracker?.setValue?.("");
    if (typeof InputEvent === "function") {
      input.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertText", data: value }));
    } else {
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const setSelectValue = (select, value) => {
    const setter = typeof HTMLSelectElement === "function"
      ? Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set
      : null;
    if (setter) setter.call(select, value);
    else select.value = value;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const pressKey = (el, key) => {
    const code = key === "Enter" ? 13 : key === "Escape" ? 27 : 0;
    const init = { key, code: key, keyCode: code, which: code, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent("keydown", init));
    el.dispatchEvent(new KeyboardEvent("keypress", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
  };

  if ([...document.querySelectorAll("input[type=password]")].some(visible)) {
    return { loginRequired: true };
  }

  const allDCs = request.allDataCenters || [];
  const matchesAlias = (raw, aliases, allowContains = true) => {
    const candidate = norm(raw);
    if (!candidate) return false;
    for (const alias of aliases) {
      const target = norm(alias);
      if (!target) continue;
      if (candidate === target) return true;
      if (allowContains && candidate.length <= 40 && target.length >= 2 && candidate.includes(target)) return true;
    }
    return false;
  };
  const matchedDCs = raw => allDCs.filter(dc => matchesAlias(raw, dc.aliases, true));
  const exactDC = raw => allDCs.find(dc => matchesAlias(raw, dc.aliases, false));
  const singleDC = raw => {
    const exact = exactDC(raw);
    if (exact) return exact;
    const list = matchedDCs(raw);
    return list.length === 1 ? list[0] : null;
  };

  const findSearchButton = (scope = document) => {
    const candidates = [...scope.querySelectorAll("button, [role=button], a.ant-btn")].filter(el => {
      if (!visible(el) || el.closest?.("tbody")) return false;
      return /^(?:搜索|查询|search|query)$/.test(norm(text(el)));
    });
    return candidates.find(el => !isDisabled(el)) || candidates[0] || null;
  };

  const regionSelect = () => [...document.querySelectorAll(".region-select")].find(visible) ||
    [...document.querySelectorAll(".ant-select, .ty-select")].find(el =>
      visible(el) && !el.closest("tbody") && exactDC(text(el))
    );
  const selectDataCenter = async () => {
    const target = request.dataCenter;
    // 1. Direct tab / radio button bar listing data centers.
    const tabs = [...document.querySelectorAll("[role=tab], .ant-tabs-tab, .ty-tabs-tab, .ant-radio-button-wrapper, .ty-radio-button-wrapper")]
      .filter(el => visible(el) && !el.closest?.("tbody") && singleDC(text(el)));
    const distinctTabs = new Set(tabs.map(el => singleDC(text(el)).id));
    if (distinctTabs.size >= 2) {
      const targetTab = tabs.find(el => singleDC(text(el))?.id === target.id);
      if (!targetTab) return { error: "未在数据中心选项中找到「" + target.label + "」，请检查账号是否开通该数据中心。" };
      const active = targetTab.getAttribute("aria-selected") === "true" ||
        targetTab.getAttribute("aria-checked") === "true" ||
        targetTab.matches(".ant-tabs-tab-active, .ty-tabs-tab-active, .ant-radio-button-wrapper-checked, .ty-radio-button-wrapper-checked, .active") ||
        !!targetTab.querySelector("input:checked");
      if (active) return { done: true, alreadySelected: true, label: target.label };
      triggerClick(targetTab);
      await sleep(150);
      return { done: true, switched: true, label: target.label };
    }

    // 2. Native <select> containing data centers.
    for (const select of [...document.querySelectorAll("select")].filter(el => visible(el) && !el.closest?.("tbody"))) {
      const opts = [...select.options];
      const dcOpts = opts.filter(o => singleDC(text(o)));
      if (new Set(dcOpts.map(o => singleDC(text(o)).id)).size < 2) continue;
      const match = dcOpts.find(o => singleDC(text(o)).id === target.id);
      if (!match) return { error: "未在数据中心下拉列表中找到「" + target.label + "」，请检查账号是否开通该数据中心。" };
      if (select.value === match.value) return { done: true, alreadySelected: true, label: target.label };
      setSelectValue(select, match.value);
      await sleep(150);
      return { done: true, switched: true, label: target.label };
    }

    // 3. Custom Ant Design / Tuya Design Select or Dropdown trigger.
    const labeledNearDC = el => {
      const container = el.closest(".ant-form-item, .ant-row, .ant-space-item, label, [class*=region], [class*=center], [class*=area]") || el.parentElement;
      const nearby = text(container) + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("placeholder") || "");
      return /数据中心|datacenter/i.test(norm(nearby));
    };
    const selectNodes = [...document.querySelectorAll(
      ".ant-select, .ty-select, [role=combobox], .ant-dropdown-trigger, [aria-haspopup=listbox], [aria-haspopup=menu]"
    )].filter(el => visible(el) && !el.closest?.("tbody"));

    let trigger = regionSelect() || selectNodes.find(el => singleDC(text(el)) && labeledNearDC(el)) ||
      selectNodes.find(el => singleDC(text(el))) ||
      selectNodes.find(el => labeledNearDC(el) && /数据中心|datacenter|请选择|select/i.test(norm(text(el))));

    if (!trigger) {
      const fallback = [...document.querySelectorAll("button, [role=button], div, span")]
        .filter(el => visible(el) && !el.closest?.("tbody") && el.children.length <= 4 && singleDC(text(el)));
      trigger = fallback.find(el => exactDC(text(el)) && labeledNearDC(el)) ||
        fallback.find(el => el.matches("button, [role=button]") || !!el.querySelector("svg, .anticon, [class*=arrow], [class*=down]"));
    }

    if (!trigger) return { waiting: true };

    const currentDC = singleDC(text(trigger));
    if (currentDC?.id === target.id) {
      return { done: true, alreadySelected: true, label: target.label };
    }

    if (!currentDC && trigger.matches(".region-select")) return { waiting: true };
    const clickable = trigger.querySelector?.(".ant-select-selector, .ant-select-selection, .ty-select-selector") || trigger;
    triggerClick(clickable);

    const findOptions = () => {
      const primary = [...document.querySelectorAll(
        "[role=option], [role=menuitem], .ant-select-item-option, .ant-select-dropdown-menu-item, .ant-dropdown-menu-item, .ty-select-item-option, .ty-dropdown-menu-item, .ant-select-dropdown li, .ant-dropdown li"
      )].filter(el => visible(el) && !trigger.contains(el) && singleDC(text(el)));
      if (primary.length) return primary;
      return [...document.querySelectorAll(
        "[class*=dropdown] [class*=item], [class*=popover] [class*=item], [class*=select-list] div, [class*=menu] li"
      )].filter(el => visible(el) && !trigger.contains(el) && el.children.length <= 2 && singleDC(text(el)));
    };

    let options = [];
    for (let i = 0; i < 12; i++) {
      await sleep(100);
      options = findOptions();
      if (options.length) break;
    }

    if (!options.length) {
      // Retry click directly on trigger once if selector inner click did not open it.
      if (clickable !== trigger) {
        triggerClick(trigger);
        for (let i = 0; i < 8; i++) {
          await sleep(100);
          options = findOptions();
          if (options.length) break;
        }
      }
    }

    if (!options.length) return { waiting: true };

    const chosen = options.find(el => exactDC(text(el))?.id === target.id) ||
      options.find(el => singleDC(text(el))?.id === target.id);
    if (!chosen) {
      pressKey(document.activeElement || clickable, "Escape");
      return { error: "未在数据中心下拉列表中找到「" + target.label + "」，请检查当前账号是否开通该数据中心。" };
    }

    triggerClick(chosen);
    return { done: true, switched: true, label: target.label };
  };

  if (request.mode === "selectDataCenter") return selectDataCenter();
  // Tuya may redirect a new tab to the previously selected region. A switch
  // can replace the entire document, so re-probe on the next injection.
  const inTargetRegion = () => {
    if (!request.dataCenter) return true;
    const region = regionSelect();
    const origin = location.origin || "https://" + location.hostname;
    return origin === request.dataCenter.origin && (!region || singleDC(text(region))?.id === request.dataCenter.id);
  };
  if (request.dataCenter && !inTargetRegion()) {
    if (request.mode === "readLogPage") return { error: "数据中心已改变，请重新下载。" };
    const reason = "未能切换到「" + request.dataCenter.label + "」，已暂停查询，请核对页面右上角的数据中心。";
    if (request.waitForSwitch) return { waiting: true, reason };
    if (!findSearchButton() && !regionSelect()) return { waiting: true, reason };
    const selection = await selectDataCenter();
    if (selection.error) return selection;
    return { waiting: true, switched: selection.switched, reason };
  }

  if (request.mode === "searchDevice") {
    const searchBtn = findSearchButton();
    const loading = () => [...document.querySelectorAll(".ant-spin-spinning, .ant-spin-blur, .ant-btn-loading, .ant-table[aria-busy=true]")].some(visible);
    if (!searchBtn || loading()) return { waiting: true };

    const byId = request.deviceId != null;
    const query = (byId ? request.deviceId : request.uuid)?.trim();
    const fieldName = byId ? "设备 ID" : "生产UUID";
    if (!query) return { error: "请输入" + fieldName + "。" };
    const fieldLabels = [
      "设备id", "设备名称", "生产uuid", "产品id", "模组sn码", "设备sn码", "设备mac地址",
      "deviceid", "devicename", "productuuid", "uuid", "productid", "modulesn", "devicesn", "mac"
    ];
    const skipInputPattern = /固件版本|firmware|开始|结束|日期|时间|date|time/i;
    const isInsideRadioOrMenu = el => {
      if (el.querySelector?.("input[type=radio]") || el.closest?.("label")?.querySelector?.("input[type=radio]")) return true;
      return !!el.closest?.(
        ".ant-radio-wrapper, .ant-radio-group, .ant-dropdown-menu, .ant-popover-inner, .ant-popover-content, .ty-radio-wrapper, .ty-radio-group, [role=radio], [role=radiogroup], [role=listbox], [role=menu]"
      );
    };
    const isPrefixNode = (el, input) => {
      if (!visible(el)) return false;
      const raw = text(el);
      const t = norm(raw);
      if (!t || !fieldLabels.includes(t)) return false;
      const hasColon = /[:：]\s*$/.test(raw);
      if (!hasColon && isInsideRadioOrMenu(el)) return false;
      if (input && typeof el.getBoundingClientRect === "function" && typeof input.getBoundingClientRect === "function") {
        const er = el.getBoundingClientRect();
        const ir = input.getBoundingClientRect();
        // Radio options in the popover sit below the input; the active prefix sits on the same row as the input.
        if (er.top >= ir.bottom - 2) return false;
      }
      return true;
    };
    const inputWrapper = input =>
      input.closest?.(".ant-input-affix-wrapper, .ant-input-group-wrapper, .ant-input-group, .ty-input-affix-wrapper, [class*=search]") ||
      input.parentElement;

    const findCompositeInput = () => {
      const inputs = [...document.querySelectorAll("input")].filter(el => {
        if (!visible(el) || el.closest?.("tbody") || el.disabled) return false;
        const type = (el.type || "text").toLowerCase();
        if (["hidden", "radio", "checkbox", "submit", "button", "file", "password"].includes(type)) return false;
        const hint = (el.placeholder || "") + " " + (el.getAttribute("aria-label") || "");
        if (skipInputPattern.test(hint)) return false;
        if (el.closest?.(".ant-picker, .ant-calendar-picker, .ant-select-selection-search")) return false;
        return true;
      });
      if (!inputs.length) return null;

      // Tier 1: input sharing a wrapper with a search-field prefix (e.g. "生产UUID：" or "设备ID：").
      for (const input of inputs) {
        let box = inputWrapper(input);
        for (let depth = 0; box && depth < 3; depth++, box = box.parentElement) {
          if (box.querySelectorAll("input:not([type=radio]):not([type=checkbox]):not([type=hidden])").length > 1) break;
          const prefix = [...box.querySelectorAll("span, div, label, button, p, b, strong")].find(el => !el.contains(input) && isPrefixNode(el, input));
          if (prefix) return { input, wrapper: box, prefix };
        }
      }

      // Tier 2: input whose placeholder/aria-label explicitly refers to UUID / device ID / search.
      const byHint = inputs.find(el => /uuid|设备id|设备名称|搜索|请输入/i.test((el.placeholder || "") + " " + (el.getAttribute("aria-label") || "")));
      if (byHint) return { input: byHint, wrapper: inputWrapper(byHint), prefix: null };

      // Tier 3: closest input to the left of the search button on roughly the same row.
      if (typeof searchBtn.getBoundingClientRect === "function") {
        const btnRect = searchBtn.getBoundingClientRect();
        const ranked = inputs
          .map(input => ({ input, rect: input.getBoundingClientRect() }))
          .filter(({ rect }) => rect.right <= btnRect.left + 40 && Math.abs(rect.top - btnRect.top) < 80)
          .sort((a, b) => (btnRect.left - a.rect.right) - (btnRect.left - b.rect.right));
        if (ranked.length) return { input: ranked[0].input, wrapper: inputWrapper(ranked[0].input), prefix: null };
      }

      return { input: inputs[inputs.length - 1], wrapper: inputWrapper(inputs[inputs.length - 1]), prefix: null };
    };

    let target = findCompositeInput();
    if (!target) return { waiting: true };

    const fieldPattern = byId ? /^(设备id|deviceid)$/ : /^(生产uuid|productuuid)$/;
    const isSearchLabel = raw => fieldPattern.test(norm(raw));
    const isSearchOption = el => visible(el) && !el.closest?.("tbody") && isSearchLabel(text(el));
    const isOptionChecked = el => {
      if (!el || el.isConnected === false) return false;
      const radio = el.matches?.("input[type=radio]") ? el : el.querySelector?.("input[type=radio]");
      if (radio?.checked) return true;
      if (el.getAttribute?.("aria-checked") === "true" || el.getAttribute?.("aria-selected") === "true") return true;
      const hasCheckedClass = node => {
        const cls = typeof node.className === "string" ? node.className : (node.getAttribute?.("class") || "");
        return /(?:^|\s|[-_])(?:checked|selected)(?:$|\s|[-_])/i.test(cls);
      };
      if (hasCheckedClass(el)) return true;
      return [...el.querySelectorAll?.("*") || []].some(hasCheckedClass);
    };
    const hasSearchPrefix = info => {
      if (info.prefix && isSearchLabel(text(info.prefix))) return true;
      if (info.wrapper) {
        const prefixHit = [...info.wrapper.querySelectorAll("span, div, label, button, p, b, strong")]
          .some(el => !el.contains(info.input) && isPrefixNode(el, info.input) && isSearchLabel(text(el)));
        if (prefixHit) return true;
      }
      return false;
    };
    const otherFields = fieldLabels.filter(label => !isSearchLabel(label) && label !== "uuid");
    const containsOtherField = el => {
      const value = norm(text(el));
      return otherFields.some(label => value.includes(label));
    };
    const siblingFieldCount = el => {
      let cur = el.parentElement;
      for (let depth = 0; cur && depth < 5; cur = cur.parentElement, depth++) {
        const t = norm(text(cur));
        if (t.length > 300) break;
        const hits = ["设备id", "设备名称", "产品id", "模组sn码", "设备sn码", "设备mac地址"].filter(k => t.includes(k)).length;
        if (hits >= 2) return hits;
      }
      return 0;
    };
    const collectSearchLeaves = info => {
      const notPrefix = el => {
        if (!el || el === info.prefix || info.prefix?.contains?.(el) || el.contains?.(info.input)) return false;
        if (el.closest?.("tbody, thead, th, script, style")) return false;
        if (/[:：]\s*$/.test(text(el))) return false;
        return true;
      };
      const leaves = [];
      if (typeof document.createTreeWalker === "function" && typeof NodeFilter !== "undefined") {
        const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!isSearchLabel(node.nodeValue)) continue;
          const el = node.parentElement;
          if (el && notPrefix(el) && !leaves.includes(el)) leaves.push(el);
        }
      }
      if (!leaves.length) {
        for (const el of document.querySelectorAll("label, span, div, li, p, a, button")) {
          if (el.children.length === 0 && isSearchLabel(text(el)) && notPrefix(el) && !leaves.includes(el)) leaves.push(el);
        }
      }
      return leaves;
    };
    const buildCandidate = (optionEl, textElHint = null) => {
      const labelOrGroup = optionEl.closest?.("label, [class*=radio], [role=radio]") || optionEl;
      const forId = optionEl.getAttribute?.("for");
      const forInput = forId ? document.getElementById?.(forId) : null;
      const siblingRadio = optionEl.previousElementSibling?.type === "radio"
        ? optionEl.previousElementSibling
        : (textElHint?.previousElementSibling?.type === "radio" ? textElHint.previousElementSibling : null);
      const radioInput = optionEl.matches?.("input[type=radio]")
        ? optionEl
        : (optionEl.querySelector?.("input[type=radio]") ||
          (forInput?.type === "radio" ? forInput : null) ||
          siblingRadio ||
          (!containsOtherField(labelOrGroup) ? labelOrGroup.querySelector?.("input[type=radio]") : null));
      const textEl = textElHint ||
        [...optionEl.querySelectorAll("span, div")].find(el => el.children.length === 0 && isSearchLabel(text(el))) ||
        optionEl;
      return { optionEl, radioInput, textEl };
    };
    const findSearchOptions = info => {
      const notPrefix = el => {
        if (!el || el === info.prefix || info.prefix?.contains?.(el) || el.contains?.(info.input)) return false;
        if (el.closest?.("tbody, thead, th, script, style")) return false;
        if (/[:：]\s*$/.test(text(el))) return false;
        return true;
      };
      const seen = new Set();
      const candidates = [];
      const addCandidate = (el, textHint = null) => {
        if (!el || seen.has(el)) return;
        seen.add(el);
        const cand = buildCandidate(el, textHint);
        if (isDisabled(cand.optionEl) || (cand.radioInput && isDisabled(cand.radioInput))) return;
        candidates.push(cand);
      };

      const radioWrappers = [...document.querySelectorAll(
        "label, [class*=radio-wrapper], [class*=radio-item], [role=radio], [role=option], [role=menuitem], li"
      )].filter(el => isSearchOption(el) && notPrefix(el));
      for (const el of radioWrappers) addCandidate(el);

      for (const leaf of collectSearchLeaves(info).filter(visible)) {
        let opt = leaf;
        for (let cur = leaf.parentElement, depth = 0; cur && depth < 4; cur = cur.parentElement, depth++) {
          if (!notPrefix(cur) || containsOtherField(cur)) break;
          if (cur.matches?.("label, [role=radio], [class*=radio], li, button, [role=option], [role=menuitem]") ||
              cur.querySelector?.("input[type=radio]")) {
            opt = cur;
            if (cur.matches?.("label, [role=radio]") || cur.querySelector?.("input[type=radio]")) break;
          }
        }
        addCandidate(opt, leaf);
      }

      const ir = typeof info.input?.getBoundingClientRect === "function" ? info.input.getBoundingClientRect() : null;
      const score = cand => {
        let s = 0;
        if (cand.radioInput) s += 50;
        const sibs = siblingFieldCount(cand.optionEl);
        s += sibs * 20;
        if (ir && typeof cand.optionEl.getBoundingClientRect === "function") {
          const r = cand.optionEl.getBoundingClientRect();
          const dy = r.top - ir.bottom;
          if (dy >= -10 && dy <= 220) s += 40;
          const dist = Math.hypot((r.left + r.right) / 2 - (ir.left + ir.right) / 2, r.top - ir.bottom);
          s -= Math.min(dist / 20, 30);
        }
        return s;
      };
      return candidates.sort((a, b) => score(b) - score(a));
    };

    const verifySearchType = (info, found) => {
      const fresh = findCompositeInput() || info;
      if (hasSearchPrefix(fresh)) return { ok: true, info: fresh };
      if (fresh.prefix) return { ok: false, info: fresh };
      if (found && (isOptionChecked(found.optionEl) || isOptionChecked(found.radioInput))) return { ok: true, info: fresh };
      const liveOptions = findSearchOptions(fresh);
      if (liveOptions.some(item => isOptionChecked(item.optionEl) || isOptionChecked(item.radioInput))) return { ok: true, info: fresh };
      return { ok: false, info: fresh };
    };

    const dispatchFocus = el => {
      if (!el) return;
      if (typeof window !== "undefined") window.focus?.();
      el.focus?.();
      const FocusCtor = typeof FocusEvent === "function" ? FocusEvent : Event;
      el.dispatchEvent(new FocusCtor("focus", { bubbles: false, view: typeof window !== "undefined" ? window : undefined }));
      el.dispatchEvent(new FocusCtor("focusin", { bubbles: true, view: typeof window !== "undefined" ? window : undefined }));
    };

    const invokeReactHandler = (el, kind) => {
      if (!el) return false;
      const propKey = Object.keys(el).find(k => k.startsWith("__reactProps$") || k.startsWith("__reactEventHandlers$"));
      const props = propKey ? el[propKey] : null;
      if (!props) return false;
      const fakeEvent = {
        target: el,
        currentTarget: el,
        nativeEvent: new Event(kind, { bubbles: true }),
        preventDefault() {},
        stopPropagation() {},
        persist() {}
      };
      if (kind === "change" && typeof props.onChange === "function") {
        props.onChange(fakeEvent);
        return true;
      }
      if (kind === "click" && typeof props.onClick === "function") {
        props.onClick(fakeEvent);
        return true;
      }
      return false;
    };

    let typeSelected = hasSearchPrefix(target);
    if (!typeSelected) {
      dispatchFocus(target.input);
      triggerClick(target.input);
      let options = [];
      for (let i = 0; i < 14; i++) {
        await sleep(80);
        options = findSearchOptions(target);
        if (options.length) break;
        if (i === 3 && target.prefix) triggerClick(target.prefix);
        if (i === 6 && target.wrapper) triggerClick(target.wrapper);
        if (i === 9) {
          dispatchFocus(target.input);
          triggerClick(target.input);
        }
      }
      if (options.length) {
        for (const found of options.slice(0, 3)) {
          const attempts = [
            // Plain click on label/wrapper first without synthetic mousedown, avoiding premature outside-click dismissal.
            () => found.optionEl.click(),
            () => {
              if (found.radioInput) {
                found.radioInput.click();
                found.radioInput.dispatchEvent(new Event("change", { bubbles: true }));
              } else {
                triggerClick(found.textEl);
              }
            },
            () => triggerClick(found.optionEl),
            () => {
              if (found.radioInput) {
                const setter = typeof HTMLInputElement === "function"
                  ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")?.set
                  : null;
                if (setter) setter.call(found.radioInput, true);
                else found.radioInput.checked = true;
                found.radioInput._valueTracker?.setValue?.("false");
                found.radioInput.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
                found.radioInput.dispatchEvent(new Event("input", { bubbles: true }));
                found.radioInput.dispatchEvent(new Event("change", { bubbles: true }));
                if (!invokeReactHandler(found.radioInput, "change")) invokeReactHandler(found.optionEl, "click");
              } else {
                triggerClick(found.textEl);
                invokeReactHandler(found.optionEl, "click");
              }
            }
          ];
          for (const attempt of attempts) {
            attempt();
            for (let j = 0; j < 4; j++) {
              await sleep(80);
              const check = verifySearchType(target, found);
              target = check.info;
              if (check.ok) {
                typeSelected = true;
                break;
              }
            }
            if (typeSelected) break;
          }
          if (typeSelected) break;
        }
      } else {
        const check = verifySearchType(target, null);
        target = check.info;
        typeSelected = check.ok;
      }
    }

    const selection = byId ? { deviceIdTypeSelected: typeSelected } : { uuidTypeSelected: typeSelected };
    if (!typeSelected) {
      return { done: true, ...selection, searched: false, reason: "未能切换到" + fieldName + "，请在页面手动选择后搜索。" };
    }
    if (!inTargetRegion()) return { waiting: true };
    setNativeValue(target.input, query);
    // The radio search control commits the field asynchronously. A plain
    // click while it is focused can submit the previous (empty) form value.
    await sleep(150);
    target.input.blur?.();
    await sleep(500);

    const rowDeviceId = (row, headers) => {
      const log = row.querySelector('a[href*="deviceId="]');
      const idColumn = headers.findIndex(h => /^(设备id|deviceid)$/.test(h));
      const nameColumn = headers.findIndex(h => /^(设备名称id|devicenameid)$/.test(h));
      const nameCell = row.children[nameColumn];
      return (log && new URL(log.href).searchParams.get("deviceId")) ||
        text(row.children[idColumn]) || text(nameCell?.children[1]) || text(nameCell).split(/\n/)[1]?.trim();
    };
    const deviceResults = () => {
      for (const table of document.querySelectorAll("table")) {
        if (!visible(table)) continue;
        const headers = [...table.querySelectorAll("thead th")].map(th => norm(text(th)));
        const index = byId ? headers.findIndex(h => /^(设备名称id|devicenameid|设备id|deviceid)$/.test(h)) : headers.findIndex(isSearchLabel);
        if (index < 0) continue;
        if (table.querySelector(".ant-table-placeholder, .ant-empty")) return { state: "empty" };
        const rows = [...table.querySelectorAll("tbody tr")].filter(row =>
          !row.matches(".ant-table-measure-row") && visible(row) && text(row.children[index])
        );
        if (!rows.length) return { state: "pending" };
        const matched = rows.every(row => {
          if (byId) return rowDeviceId(row, headers) === query;
          // Only production UUIDs are masked by the platform.
          const value = text(row.children[index]);
          if (!value.includes("*")) return value === query;
          const [prefix, suffix] = value.split(/\*+/);
          return suffix?.length >= 4 && query.startsWith(prefix) && query.endsWith(suffix);
        });
        return { state: matched ? "matched" : "mismatch", headers, rows };
      }
      return { state: "unknown" };
    };
    const readBinding = async ({ headers, rows }) => {
      const status = headers.findIndex(h => /^(设备状态|devicestatus)$/.test(h));
      const bound = rows.filter(row => /已绑定|\bbound\b/i.test(text(row.children[status])));
      if (!bound.length) {
        const unbound = rows.every(row => /未绑定|\bunbound\b/i.test(text(row.children[status])));
        return { unbound };
      }
      const row = bound[0];
      const deviceId = rowDeviceId(row, headers);
      if (!deviceId || !/^[\w-]+$/.test(deviceId)) return { bindingError: "未能读取已绑定设备的 ID。" };

      const binding = { deviceId, multiple: bound.length > 1 };
      const details = [...row.querySelectorAll("a, button, [role=button]")].find(el =>
        visible(el) && !isDisabled(el) && /^(详情|details)$/.test(norm(text(el)))
      );
      if (!details) return { binding };
      triggerClick(details);
      // The drawer may still show the previous device while the request is pending.
      for (let i = 0; i < 50; i++) {
        await sleep(120);
        if (!inTargetRegion()) return { error: "数据中心已改变，请重新查找设备。" };
        for (const drawer of document.querySelectorAll(".ant-drawer-open, .ant-modal, [role=dialog]")) {
          if (drawer.querySelector(".ant-spin-spinning, [aria-busy=true]")) continue;
          const labels = [...drawer.querySelectorAll("label, .ant-descriptions-item-label")].filter(visible);
          const field = pattern => text(labels.find(el => pattern.test(norm(text(el))))?.nextElementSibling);
          if (field(/^(设备id|deviceid)$/) !== deviceId) continue;
          binding.user = field(/^(绑定用户|bounduser)$/);
          binding.app = field(/^(绑定app|boundapp)$/);
          const slots = Array(5).fill("");
          for (const label of labels) {
            const key = norm(text(label));
            const number = key.match(/^(?:围栏|fence)([1-5])(?:数据|信息|data|info)?$/)?.[1];
            const index = number ? Number(number) - 1 : ["246", "242", "243", "244", "245"].indexOf(key.replace(/^dp/, ""));
            if (index >= 0) slots[index] = text(label.nextElementSibling).slice(0, 16385);
          }
          binding.slots = slots;
          // Device DP values can arrive after the activation fields.
          if (binding.user && binding.app && slots.every(v => v && v !== "-")) return { binding };
        }
      }
      return { binding };
    };
    const failed = reason => ({ done: true, ...selection, searched: false, reason });
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!inTargetRegion()) return { waiting: true };
      const live = findCompositeInput();
      if (!live || live.input.value !== query || (live.prefix && !hasSearchPrefix(live))) {
        return failed("页面重置了" + fieldName + "，请核对输入后重新搜索。");
      }
      const btn = findSearchButton(live.input.closest("form") || document);
      if (loading() || isDisabled(btn)) return { waiting: true, reason: "设备列表或搜索按钮尚未就绪，请稍后重试。" };
      const before = deviceResults().state;
      triggerClick(btn);
      let sawLoading = false;
      for (let i = 0; i < 80; i++) {
        await sleep(100);
        if (loading()) {
          sawLoading = true;
          continue;
        }
        if (!inTargetRegion()) return { waiting: true };
        const results = deviceResults();
        const { state } = results;
        if (state === "unknown" && before === "unknown") return { done: true, ...selection, searched: true, verified: false };
        if ((state === "matched" || state === "empty") && (sawLoading || before !== state)) {
          const info = state === "matched" ? await readBinding(results) : {};
          return { done: true, ...selection, searched: true, verified: true, empty: state === "empty", ...info };
        }
        if (i >= 19) break;
      }
      if (loading()) return failed("设备列表仍在加载，请稍后核对查询结果。");
    }
    return failed("已点击搜索并重试一次，未能确认列表已按" + fieldName + "筛选，请在页面核对。");
  }

  if (request.mode === "searchLog" || request.mode === "readLogPage") {
    const searchBtn = findSearchButton();
    const range = request.timeRange;
    const deviceId = request.deviceId?.trim();
    const findDeviceInput = () => {
      const candidates = [...document.querySelectorAll("input, textarea")].filter(el =>
        visible(el) && !isDisabled(el) && !el.readOnly && !el.closest("tbody, .ant-picker, .ty-picker-range, .ant-calendar-picker") &&
        (!el.type || ["text", "search", "textarea"].includes(el.type))
      );
      const isDeviceId = hint => /^(?:请输入|输入|pleaseenter|enter)?(?:设备id|deviceid|devid)$/.test(norm(hint).replace(/^[*＊]/, ""));
      const matches = candidates.filter(el => {
        const hints = [el.getAttribute("aria-label"), el.placeholder, el.getAttribute("name"), el.getAttribute("id")];
        if (hints.some(isDeviceId) || /(?:^|[_-])dev(?:ice)?[_-]?id$/i.test(el.getAttribute("id"))) return true;
        if (/^(?:请输入|输入|pleaseenter|enter)?(?:设备id|deviceid)(?![a-z])/.test(norm(el.placeholder))) return true;
        if ([...(el.labels || [])].some(label => isDeviceId(text(label)))) return true;
        if (hints.some(hint => /产品id|productid|uuid|设备名称|devicename|firmware|固件版本/.test(norm(hint)))) return false;
        // Ant Design often renders a sibling form label or prefix with a generic placeholder.
        for (let box = el.parentElement, i = 0; box && i < 4; box = box.parentElement, i++) {
          if (box.querySelectorAll("input, textarea").length > 1) break;
          if ([...box.querySelectorAll("label, span, div, .ant-form-item-label, .ty-form-item-label")]
            .some(label => visible(label) && isDeviceId(text(label)))) return true;
        }
        return false;
      });
      return matches.length === 1 ? matches[0] : null;
    };

    const findRangeInputs = () => {
      // AntD v4/v5 RangePicker
      for (const picker of [...document.querySelectorAll(".ant-picker-range, .ty-picker-range, .ant-calendar-picker")].filter(el => visible(el) && !el.closest?.("tbody"))) {
        const inputs = [...picker.querySelectorAll("input")].filter(visible);
        if (inputs.length >= 2) return { picker, start: inputs[0], end: inputs[1] };
      }
      // Generic pair of start/end inputs
      const inputs = [...document.querySelectorAll("input")].filter(el => {
        if (!visible(el) || el.closest?.("tbody") || el.disabled) return false;
        const type = (el.type || "text").toLowerCase();
        return !["hidden", "radio", "checkbox", "submit", "button", "file", "password"].includes(type);
      });
      const start = inputs.find(el => /开始时间|开始日期|起始时间|start\s*(?:time|date)/i.test((el.placeholder || "") + " " + (el.getAttribute("aria-label") || "")));
      const end = inputs.find(el => el !== start && /结束时间|结束日期|截止时间|end\s*(?:time|date)/i.test((el.placeholder || "") + " " + (el.getAttribute("aria-label") || "")));
      if (start && end) return { picker: start.closest(".ant-picker, .ant-calendar-picker") || start.parentElement, start, end };
      return null;
    };

    const findDirectTimeControl = () => [...document.querySelectorAll(
      "button, [role=radio], [role=tab], .ant-radio-button-wrapper, .ty-radio-button-wrapper, .ant-tag, .ant-tabs-tab, label"
    )].find(el => {
      if (!visible(el) || el.closest?.("tbody") || isDisabled(el)) return false;
      const t = text(el);
      if (/^(?:搜索|查询|重置|search|query|reset)$/i.test(norm(t))) return false;
      return matchesAlias(t, range.aliases, false);
    });

    const pickerOk = () => [...document.querySelectorAll(".ant-picker-ok button, .ant-calendar-ok-btn")].find(visible);
    const waitUntil = async (check, attempts = 16) => {
      for (let i = 0; i < attempts; i++) {
        if (check()) return true;
        await sleep(60);
      }
      return false;
    };
    // The Tuya RangePicker uses a strict format with two spaces before HH:mm:ss.
    const timeValue = (input, side) => {
      const sample = input.value.trim();
      const pattern = sample.match(/^\d{4}([-\/])\d\d[-\/]\d\d(\s+)\d\d:\d\d(:\d\d)?$/);
      const value = range[side + (pattern && !pattern[3] ? "HM" : "Text")];
      return value.replaceAll("-", pattern?.[1] || "-").replace(" ", pattern?.[2] || " ");
    };
    const matchesRange = () => {
      const pair = findRangeInputs();
      if (!pair) return false;
      return ["start", "end"].every(side => {
        const value = pair[side].value.trim().replaceAll("/", "-").replace(/\s+/g, " ");
        return value === range[side + "Text"] || value === range[side + "HM"];
      });
    };
    if (request.mode === "readLogPage") {
      if (!/^\/device\/log\/?$/.test(location.pathname) || !matchesRange() ||
          (findDeviceInput()?.value.trim() || "") !== deviceId) {
        return { error: "日志页、设备 ID 或起止时间已改变，请重新下载。" };
      }
      const notice = [...document.querySelectorAll(".ant-message-error, .ant-alert-error, .ant-form-item-explain-error, .ant-legacy-form-explain")].find(visible);
      if (notice) return { error: "涂鸦查询失败，请检查日志页面的提示。" };
      if ([...document.querySelectorAll(".ant-spin-spinning, .ant-spin-blur, .ant-btn-loading, [aria-busy=true]")].some(visible)) {
        return { waiting: true };
      }
      // Tuya uses separate tables for the fixed header and scrolling body.
      const header = [...document.querySelectorAll("thead")].find(el => visible(el) &&
        [...el.querySelectorAll("th")].some(th => /^(时间|time)(?:[（(\s]|$)/i.test(text(th))));
      if (!header) return { waiting: true };
      const table = header.closest(".ant-table, .ty-table") || header.closest("table");
      const columns = [...header.querySelectorAll("th")].map((th, index) => ({ index, title: text(th) }))
        .filter(col => col.title);
      const numberCol = columns.findIndex(col => /^(序号|no\.?|#|index)$/i.test(col.title));
      const timeCol = columns.findIndex(col => /^(时间|time)(?:[（(\s]|$)/i.test(col.title));
      if (numberCol < 0 || timeCol < 0) return { error: "无法识别日志序号或时间列，请检查页面。" };
      const next = [...document.querySelectorAll("button[class*=Pagination_next-btn]")].find(visible) ||
        [...document.querySelectorAll(".ant-pagination-next, button[aria-label=下一页], button[title=下一页]")].find(visible);
      const hasNext = !!next && !isDisabled(next) && !next.classList.contains("ant-pagination-disabled") &&
        !next.querySelector("button:disabled");
      const rows = [];
      for (const row of table.querySelectorAll("tbody tr")) {
        if (row.matches(".ant-table-measure-row, .ant-table-placeholder, .ant-table-expanded-row") || !visible(row)) continue;
        if (columns.some(col => !row.children[col.index])) return { error: "日志表格列不完整，请重新下载。" };
        const cells = columns.map(col => text(row.children[col.index]));
        rows.push({ number: Number(cells[numberCol]), time: cells[timeCol], cells });
      }
      if (!rows.length) {
        if (!table.querySelector(".ant-table-placeholder, .ant-empty") || !request.allowEmpty) return { waiting: true };
        return { rows, hasNext };
      }
      if (!next) return { error: "未识别到日志翻页控件，无法确认是否已到最后一页。" };
      if (request.advance) {
        if (rows.at(-1).number !== request.after || !hasNext) return { error: "日志页码已改变，请重新下载。" };
        triggerClick(next);
        return { waiting: true, advanced: true };
      }
      if (rows.at(-1).number === request.after) return { waiting: true };
      return { headers: columns.map(col => col.title), rows, hasNext };
    }
    const timeFailure = () => ({
      done: true, searched: false, timeApplied: false,
      error: "未能确认「" + range.label + "」，已停止自动搜索。请手动选择 " + range.startText + " 至 " + range.endText + "。"
    });
    const fillRange = async () => {
      // Legacy pickers expose both editable fields inside a single popup.
      const popupInputs = [...document.querySelectorAll(".ant-calendar-picker-container .ant-calendar-input, .ant-picker-dropdown input")]
        .filter(el => visible(el) && !el.readOnly && !el.disabled);
      for (const [index, side] of ["start", "end"].entries()) {
        const pair = findRangeInputs();
        if (!pair) return false;
        const input = popupInputs.length >= 2 ? popupInputs[index] : pair[side];
        if (input.readOnly || isDisabled(input)) return false;
        if (side === "end" && popupInputs.length < 2 && !input.closest(".ant-picker-input-active")) {
          triggerClick(input);
          await sleep(120);
        }
        const value = timeValue(input, side);
        setNativeValue(input, value);
        // Let React parse the text before confirming. The first OK switches
        // the active field. The second commits the pair to the log form.
        await sleep(160);
        const separate = !!input.closest(".ant-picker-input") && !!pickerOk();
        if (pickerOk() && (separate || side === "end")) {
          if (!await waitUntil(() => !isDisabled(pickerOk()))) return false;
          triggerClick(pickerOk());
          if (separate && side === "start") {
            await waitUntil(() => findRangeInputs()?.end.closest(".ant-picker-input-active") || !pickerOk());
          }
        } else if (!pickerOk()) {
          pressKey(input, "Enter");
        }
        await sleep(120);
      }
      return waitUntil(() => !pickerOk() && matchesRange());
    };

    if (deviceId) {
      const input = findDeviceInput();
      if (!input) return { waiting: true, deviceIdApplied: false, reason: "未识别到唯一的设备 ID 输入框，请在日志页手动填写并搜索。" };
      if (input.value !== deviceId) {
        setNativeValue(input, deviceId);
        input.blur?.();
        await sleep(200);
      }
      if (findDeviceInput()?.value !== deviceId) return { done: true, searched: false, deviceIdApplied: false, reason: "设备 ID 未能填入，请手动核对。" };
    }
    const rangeInputs = findRangeInputs();
    const directBtn = findDirectTimeControl();
    if (!searchBtn && !rangeInputs && !directBtn) return { waiting: true };

    let timeApplied = false;
    let method = "";

    // Strategy 1: Direct quick-range button / radio / tab on page.
    if (directBtn && !rangeInputs) {
      triggerClick(directBtn);
      await sleep(150);
      timeApplied = true;
      method = "preset";
    }

    // Strategy 2: Native or custom select for quick time ranges.
    if (!timeApplied && !rangeInputs) {
      const timeHint = /时间|最近|近\d|今天|今日|小时|天|time|range/i;
      for (const select of [...document.querySelectorAll("select")].filter(el => visible(el) && !el.closest?.("tbody"))) {
        const match = [...select.options].find(o => matchesAlias(text(o), range.aliases, false));
        if (match) {
          setSelectValue(select, match.value);
          await sleep(150);
          timeApplied = true;
          method = "select";
          break;
        }
      }
      if (!timeApplied) {
        const customSelects = [...document.querySelectorAll(".ant-select, .ty-select, [role=combobox]")]
          .filter(el => visible(el) && !el.closest?.("tbody") && !singleDC(text(el)))
          .filter(el => {
            const container = el.closest(".ant-form-item, .ant-row, label") || el.parentElement;
            return timeHint.test(text(el) + " " + text(container));
          });
        for (const select of customSelects) {
          if (matchesAlias(text(select), range.aliases, false)) {
            timeApplied = true;
            method = "select";
            break;
          }
          const clickable = select.querySelector?.(".ant-select-selector, .ant-select-selection") || select;
          triggerClick(clickable);
          let found = null;
          for (let i = 0; i < 8; i++) {
            await sleep(80);
            found = [...document.querySelectorAll("[role=option], .ant-select-item-option, .ant-select-dropdown-menu-item, .ty-select-item-option, li")]
              .find(el => visible(el) && !select.contains(el) && matchesAlias(text(el), range.aliases, false));
            if (found) break;
          }
          if (found) {
            triggerClick(found);
            await sleep(150);
            timeApplied = true;
            method = "select";
            break;
          }
          pressKey(document.activeElement || clickable, "Escape");
          await sleep(80);
        }
      }
    }

    // Strategy 3: RangePicker popup quick-preset or direct start/end input fill.
    if (!timeApplied && rangeInputs) {
      rangeInputs.start.focus?.();
      triggerClick(rangeInputs.start);
      let popupPreset;
      await waitUntil(() => {
        popupPreset = [...document.querySelectorAll(
          ".ant-picker-presets li, .ant-picker-presets button, .ant-picker-ranges li, .ant-picker-ranges .ant-tag, .ant-picker-ranges a, .ant-calendar-footer-extra a, .ant-calendar-footer-extra .ant-tag"
        )].find(el => visible(el) && matchesAlias(text(el), range.aliases, false));
        return popupPreset || pickerOk();
      }, 8);
      if (popupPreset) {
        triggerClick(popupPreset);
        await sleep(150);
        if (!isDisabled(pickerOk())) triggerClick(pickerOk());
        method = "picker-preset";
      } else {
        if (!await fillRange()) return timeFailure();
        method = "range-input";
      }
      findRangeInputs()?.end.blur?.();
      await sleep(250);
      timeApplied = !pickerOk() && matchesRange();
      if (!timeApplied) return timeFailure();
    }
    if (!timeApplied) return { waiting: true, reason: "未识别到日志时间控件，已停止自动搜索。" };

    // A range change can replace or clear the controlled device field.
    if (deviceId) {
      const input = findDeviceInput();
      if (input && input.value !== deviceId) {
        setNativeValue(input, deviceId);
        await sleep(120);
      }
      if (findDeviceInput()?.value !== deviceId) {
        return { done: true, searched: false, deviceIdApplied: false, reason: "设备 ID 未能填入，已停止自动搜索，请在日志页手动填写并查询。" };
      }
    }
    if (rangeInputs && (!matchesRange() || pickerOk())) return timeFailure();
    const result = { done: true, timeApplied, method, deviceIdApplied: !!deviceId };
    if (!inTargetRegion()) return { waiting: true };
    const btn = findSearchButton();
    if (!btn) {
      return { ...result, searched: false, reason: "未找到搜索按钮，请手动点击查询。" };
    }
    if (isDisabled(btn)) {
      return { ...result, searched: false, reason: "搜索按钮当前不可用，请在页面核对筛选条件后点击搜索。" };
    }
    triggerClick(btn);
    await sleep(250);
    if (request.verifyLogDevice && deviceId) {
      // Device errors can arrive asynchronously, after the form accepted the ID.
      for (let attempt = 0; attempt < 20; attempt++) {
        if (!inTargetRegion() || !/^\/device\/log\/?$/.test(location.pathname)) break;
        const notices = document.querySelectorAll(
          ".ant-message, .ant-message-error, .ant-alert, .ant-alert-error, .ant-notification, .ant-form-item-explain-error, .ant-legacy-form-explain, " +
          ".ty-message, .ty-alert, [role=alert], .ant-empty, .ant-table-placeholder, .ty-empty"
        );
        const missing = [...notices].some(el => visible(el) &&
          /(?:未找到|未查到|未查询到|找不到|搜索不到|未搜索到|没有找到|未匹配到).{0,16}设备|设备.{0,16}(?:不存在|未找到|无效|不正确)|device.{0,24}(?:not found|does not exist|doesn't exist)|no (?:matching )?devices? found/i.test(text(el)));
        if (missing) return { ...result, searched: true, deviceMissing: true };
        const loading = [...document.querySelectorAll(".ant-spin-spinning, .ant-spin-blur, .ant-btn-loading, [aria-busy=true]")].some(visible);
        if (!loading) {
          const value = findDeviceInput()?.value.trim();
          if (value === "" && attempt >= 3) return { ...result, searched: true, deviceIdApplied: false };
          if ([...document.querySelectorAll("tbody tr:not(.ant-table-placeholder):not(.ant-table-measure-row)")].some(visible)) break;
        }
        await sleep(250);
      }
    }
    if (rangeInputs && !matchesRange()) {
      return { ...result, timeApplied: false, searched: true, error: "搜索后页面重置了时间段，请在日志页核对起止时间。" };
    }
    return { ...result, searched: true };
  }

  return { error: "未知的操作模式。" };
}
