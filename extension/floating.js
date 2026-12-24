// Keep the launcher isolated from page styles. Only the extension window renders account data.
(() => {
  const host = document.createElement("div");
  host.style.cssText = "all:initial!important;position:fixed!important;z-index:2147483647!important;width:44px!important;height:44px!important";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    button { border:0; padding:0; cursor:pointer; display:grid; place-items:center; user-select:none }
    button:focus-visible { outline:3px solid #35b697; outline-offset:3px }
    .ball { width:44px; height:44px; border-radius:50%; background:white url("${chrome.runtime.getURL("icons/briefcase.svg")}") center/cover no-repeat;
      border:2px solid white; box-shadow:0 3px 14px #07383040,0 1px 3px #07383030; touch-action:none }
    .ball:hover { filter:brightness(1.12) }
    .ball:active { cursor:grabbing }
    .hide { position:absolute; top:-7px; right:-6px; width:19px; height:19px; border-radius:50%;
      background:white; color:#405650; font:16px/1 system-ui; box-shadow:0 1px 6px #07383044; opacity:0; pointer-events:none }
    :host(:hover) .hide, .hide:focus-visible { opacity:1; pointer-events:auto }
    .hide:hover { background:#e6f4ef }
    .shortcuts { position:absolute; left:0; top:100%; display:flex; flex-direction:column; gap:8px;
      padding:8px 1px 0; visibility:hidden; opacity:0; transition:opacity .12s,visibility 0s .16s }
    .shortcuts.up { top:auto; bottom:100%; flex-direction:column-reverse; padding:0 1px 8px }
    :host(:hover) .shortcuts:not(.dragging), .shortcuts:focus-within, .ball:focus-visible ~ .shortcuts {
      visibility:visible; opacity:1; transition-delay:0s }
    .shortcuts button { position:relative; width:42px; height:42px; background:white; border-radius:50%;
      box-shadow:0 2px 10px #07383030,0 0 0 1px #07383014; font:700 11px system-ui; color:#0f6158;
      transition:background-color .12s,color .12s }
    .shortcuts button:hover, .shortcuts button:focus-visible { background:#0f6158; color:white }
    .shortcuts button::after { content:attr(aria-label); position:absolute; right:calc(100% + 9px);
      padding:5px 9px; background:#16302b; color:white; font:12px/1.5 system-ui; border-radius:6px;
      white-space:nowrap; display:none; pointer-events:none }
    .shortcuts.left button::after { left:calc(100% + 9px); right:auto }
    .shortcuts button:is(:hover,:focus-visible)::after { display:block }
  `;
  const ball = document.createElement("button");
  ball.className = "ball";
  ball.title = "打开工作助手 · 拖动可调整位置";
  ball.setAttribute("aria-label", "打开工作助手");
  const hide = document.createElement("button");
  hide.className = "hide";
  hide.textContent = "×";
  hide.title = "本页暂时隐藏，刷新后恢复";
  let dismissed = false;
  hide.onclick = () => { dismissed = true; host.remove(); };
  const menu = document.createElement("div");
  menu.className = "shortcuts";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "工作助手快捷入口");
  const tuyaSite = /(^|\.)tuya\.(com|cn)$/.test(location.hostname);
  const shortcuts = tuyaSite ? [
    ["device", "搜索设备", "M17 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 16l6 6"],
    ["log", "查看 Log", "M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4"]
  ] : [["jira", "JIRA"], ["tuya", "TUYA"]];
  for (const [target, label, path] of shortcuts) {
    const button = document.createElement("button");
    button.setAttribute("aria-label", label);
    if (path) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.style.cssText = "width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round;stroke-linecap:round";
      const line = document.createElementNS(svg.namespaceURI, "path");
      line.setAttribute("d", path);
      svg.append(line);
      button.append(svg);
    } else button.textContent = label;
    button.onclick = event => {
      if (event.isTrusted) send("ball-open", { ...anchor(event), target });
    };
    menu.append(button);
  }
  root.append(style, ball, hide, menu);

  let side = "left", ratio = 0.72, drag;
  const limit = (value, max) => Math.max(0, Math.min(value, max));
  function place(x, y) {
    host.style.setProperty("left", Math.round(x) + "px", "important");
    host.style.setProperty("top", Math.round(y) + "px", "important");
  }
  function dock() {
    place(side === "left" ? 10 : innerWidth - 54, 12 + ratio * Math.max(0, innerHeight - 68));
    hide.style.right = side === "left" ? "-6px" : "31px";
    menu.classList.toggle("left", side === "left");
    menu.classList.toggle("up", host.getBoundingClientRect().bottom + 108 > innerHeight);
    menu.classList.remove("dragging");
  }
  function send(type, data = {}) {
    return chrome.runtime.sendMessage({ type, ...data }).catch(() => host.remove());
  }
  ball.onpointerdown = event => {
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary) return;
    const rect = host.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
    ball.setPointerCapture(event.pointerId);
  };
  ball.onpointermove = event => {
    if (!drag || !ball.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    menu.classList.add("dragging");
    place(limit(drag.left + dx, innerWidth - 44), limit(drag.top + dy, innerHeight - 44));
  };
  ball.onpointerup = event => {
    if (!drag?.moved) return;
    const rect = host.getBoundingClientRect();
    side = rect.left + 22 < innerWidth / 2 ? "left" : "right";
    ratio = limit((rect.top - 12) / Math.max(1, innerHeight - 68), 1);
    dock();
    send("ball-position", anchor(event));
  };
  ball.onpointercancel = () => { drag = null; dock(); };
  function anchor(event) {
    const rect = host.getBoundingClientRect();
    const keyboard = event.type === "click" && !event.detail;
    const x = keyboard ? window.screenX : event.screenX - event.clientX;
    const y = keyboard ? window.screenY + outerHeight - innerHeight : event.screenY - event.clientY;
    return {
      side, ratio, x: x + (side === "left" ? rect.right + 12 : rect.left - 12),
      y: y + rect.top + rect.height / 2,
      bounds: { left: screen.availLeft, top: screen.availTop, width: screen.availWidth, height: screen.availHeight }
    };
  }
  ball.onclick = event => {
    if (!event.isTrusted || (event.detail && drag?.moved)) return;
    send("ball-open", { ...anchor(event), target: tuyaSite ? "tuya" : "jira" });
  };
  function render(state) {
    if (!state?.enabled || dismissed) return host.remove();
    side = state.side;
    ratio = state.ratio;
    if (!host.isConnected) document.documentElement.append(host);
    dock();
  }
  window.addEventListener("resize", dock);
  const refresh = () => send("ball-init").then(render);
  chrome.runtime.onMessage.addListener(message => {
    if (message.type === "ball-refresh") refresh();
  });
  refresh();
})();
