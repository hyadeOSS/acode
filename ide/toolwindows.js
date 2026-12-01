// Tool windows: the panels around the editor (Project on the left; Terminal, Run, Debug,
// Problems, Git and Find at the bottom), opened from the stripe on the left edge. One per
// side is visible at a time. Sizes and which ones are open are remembered per viewer.
(function () {
  "use strict";
  const { el, icon } = ACode;
  const windows = new Map();
  const LAYOUT_KEY = "acode.layout";
  const layout = Object.assign({ left: "project", bottom: null, leftWidth: 270, bottomHeight: 270 }, ACode.storage.get(LAYOUT_KEY, {}));
  const saveLayout = () => ACode.storage.set(LAYOUT_KEY, layout);
  const container = side => document.getElementById(side === "left" ? "tool-left" : "tool-bottom");
  const stripe = () => document.getElementById("stripe");

  function register(id, spec) {
    const win = { id, ...spec, mounted: false, pane: null, head: null, button: null };
    windows.set(id, win);
    win.button = el("button.icon-btn", { title: spec.title(), "aria-label": spec.title(), dataset: { tool: id }, onclick: () => toggle(id) }, icon(spec.icon));
    win.button.addEventListener("mouseenter", () => { win.button.title = `${spec.title()}${ACode.actions.label("tool." + id) ? "  " + ACode.actions.label("tool." + id) : ""}`; });
    placeButtons();
    ACode.actions.register("tool." + id, {
      title: () => hyadeOSI18n.t("acode.tool.toggle", "Show/hide {name}", { name: spec.title() }), icon: spec.icon,
      run: () => toggle(id), keys: spec.keys || {}
    });
    return win;
  }

  function placeButtons() {
    const host = stripe();
    host.innerHTML = "";
    const all = [...windows.values()].sort((a, b) => (a.order || 0) - (b.order || 0));
    all.filter(w => w.side === "left").forEach(w => host.append(w.button));
    host.append(el("div.spacer"));
    all.filter(w => w.side === "bottom").forEach(w => host.append(w.button));
  }

  function mount(win) {
    if (win.mounted) return;
    win.mounted = true;
    win.head = el("div.tool-head", {}, el("span.tool-title", {}, win.title()));
    win.actions = el("div.tb-group");
    win.tabsHost = el("div.tool-tabs");
    win.head.append(win.tabsHost, win.actions,
      el("button.icon-btn", { title: hyadeOSI18n.t("acode.tool.hide", "Hide"), onclick: () => hide(win.id) }, icon(win.side === "left" ? "left_panel_close" : "keyboard_arrow_down")));
    win.content = el("div.tool-content");
    win.pane = el("div", { style: { display: "flex", flexDirection: "column", height: "100%", minHeight: "0" }, dataset: { pane: win.id } }, win.head, win.content);
    container(win.side).append(win.pane);
    win.mount({ content: win.content, actions: win.actions, tabs: win.tabsHost, head: win.head });
  }

  function show(id, focus) {
    const win = windows.get(id);
    if (!win) return;
    mount(win);
    const host = container(win.side);
    for (const other of windows.values()) {
      if (other.side !== win.side) continue;
      other.button.classList.toggle("on", other === win);
      if (other.pane) other.pane.style.display = other === win ? "flex" : "none";
    }
    host.classList.remove("closed");
    if (win.side === "left") { host.style.width = layout.leftWidth + "px"; layout.left = id; }
    else { host.style.height = layout.bottomHeight + "px"; layout.bottom = id; }
    saveLayout();
    win.onShow && win.onShow();
    if (focus !== false && win.focus) setTimeout(() => win.focus(), 30);
    ACode.emit("layout");
  }
  function hide(id) {
    const win = windows.get(id);
    if (!win) return;
    const host = container(win.side);
    if (win.side === "left" ? layout.left !== id : layout.bottom !== id) return;
    host.classList.add("closed");
    win.button.classList.remove("on");
    if (win.side === "left") layout.left = null; else layout.bottom = null;
    saveLayout();
    ACode.emit("layout");
    if (ACode.editor) ACode.editor.focus();
  }
  const isShown = id => { const win = windows.get(id); return !!win && (win.side === "left" ? layout.left === id : layout.bottom === id); };
  const toggle = id => isShown(id) ? hide(id) : show(id);

  function badge(id, count, kind) {
    const win = windows.get(id);
    if (!win) return;
    let node = win.button.querySelector(".badge");
    if (!count) { if (node) node.remove(); return; }
    if (!node) { node = el("span.badge"); win.button.append(node); }
    node.className = "badge" + (kind === "warn" ? " warn" : "");
    node.textContent = count > 99 ? "99+" : String(count);
  }

  // Panel tabs inside a tool window's header (Git: Changes / Log; Run: one per session...).
  function tabs(host, items, current, onPick) {
    host.innerHTML = "";
    for (const item of items) {
      host.append(el("button.tool-tab" + (item.id === current ? ".on" : ""), { onclick: () => onPick(item.id) }, item.label));
    }
  }

  function restore() {
    if (layout.left && windows.has(layout.left)) show(layout.left, false);
    if (layout.bottom && windows.has(layout.bottom)) show(layout.bottom, false);
  }

  function dragSplitter(splitter, onMove) {
    splitter.addEventListener("pointerdown", event => {
      event.preventDefault();
      splitter.setPointerCapture(event.pointerId);
      splitter.classList.add("drag");
      document.body.style.cursor = getComputedStyle(splitter).cursor;
      const frames = document.querySelectorAll("iframe");
      frames.forEach(f => f.style.pointerEvents = "none");
      const move = e => onMove(e);
      const up = () => {
        splitter.classList.remove("drag");
        document.body.style.cursor = "";
        frames.forEach(f => f.style.pointerEvents = "");
        splitter.removeEventListener("pointermove", move);
        saveLayout();
        ACode.emit("layout");
      };
      splitter.addEventListener("pointermove", move);
      splitter.addEventListener("pointerup", up, { once: true });
    });
  }
  function initSplitters() {
    const left = container("left"), bottom = container("bottom");
    left.style.transition = "none"; bottom.style.transition = "none";
    dragSplitter(document.getElementById("split-left"), event => {
      if (left.classList.contains("closed")) return;
      layout.leftWidth = Math.max(170, Math.min(innerWidth * 0.5, event.clientX - left.getBoundingClientRect().left));
      left.style.width = layout.leftWidth + "px";
    });
    dragSplitter(document.getElementById("split-bottom"), event => {
      if (bottom.classList.contains("closed")) return;
      layout.bottomHeight = Math.max(120, Math.min(innerHeight * 0.75, bottom.getBoundingClientRect().bottom - event.clientY));
      bottom.style.height = layout.bottomHeight + "px";
    });
    requestAnimationFrame(() => { left.style.transition = ""; bottom.style.transition = ""; });
  }

  ACode.tools = { register, show, hide, toggle, isShown, badge, tabs, restore, initSplitters, get: id => windows.get(id) };
})();
