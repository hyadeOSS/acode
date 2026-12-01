// ACode core: the shared state and the small toolkit every part of the IDE uses
// (DOM helper, events, server calls, menus, dialogs, toasts, actions and keymaps).
(function () {
  "use strict";
  const P = window.ACodePipeline;

  // ---------------------------------------------------------------- state and events
  const listeners = new Map();
  const ACode = window.ACode = {
    P,
    project: null,          // the open project (see pipeline.js: { name, root, files, binary, folders })
    settings: ACodeSettingsModel.load(read(ACodeSettingsModel.KEY)),
    problems: ACodeProblemsStore.create(),
    caps: { shellOrigin: false, git: false, debug: false, admin: true },
    on(event, fn) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); return () => listeners.get(event).delete(fn); },
    emit(event, data) { (listeners.get(event) || []).forEach(fn => { try { fn(data); } catch (error) { console.error(`[acode] ${event}`, error); } }); }
  };

  // ---------------------------------------------------------------- storage (per viewer)
  function read(key) { try { return localStorage.getItem(key); } catch (error) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, value); } catch (error) {} }
  ACode.storage = {
    get(key, fallback) { try { const raw = read(key); return raw == null ? fallback : JSON.parse(raw); } catch (error) { return fallback; } },
    set(key, value) { write(key, JSON.stringify(value)); },
    remove(key) { try { localStorage.removeItem(key); } catch (error) {} }
  };

  // ---------------------------------------------------------------- DOM
  function el(tag, attrs, ...children) {
    const [name, ...classes] = tag.split(".");
    const node = document.createElement(name || "div");
    if (classes.length) node.className = classes.join(" ");
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === "class") node.className += (node.className ? " " : "") + value;
      else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else if (key === "text") node.textContent = value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }
  const icon = (name, cls) => el(`span.ms${cls ? "." + cls : ""}`, { "aria-hidden": "true" }, name);
  ACode.el = el;
  ACode.icon = icon;

  // ---------------------------------------------------------------- server calls
  ACode.api = async function api(url, body) {
    const options = body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const response = await fetch(url, options);
    let data = {};
    try { data = await response.json(); } catch (error) {}
    if (!response.ok || data.success === false) {
      throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { status: response.status, code: data.code || null, output: data.output || "" });
    }
    return data;
  };

  // ---------------------------------------------------------------- looks
  const TILE_COLORS = [["#4c8dff", "#7a3cff"], ["#3ddc97", "#1b9e8f"], ["#ff8a4c", "#ff4c7a"], ["#b48cff", "#6a4cff"], ["#ffcf4c", "#ff8a4c"], ["#4cd5ff", "#4c8dff"], ["#ff5c9a", "#b44cff"]];
  ACode.tileStyle = name => {
    let hash = 0;
    for (const ch of String(name)) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    const [a, b] = TILE_COLORS[hash % TILE_COLORS.length];
    return `background: linear-gradient(145deg, ${a}, ${b})`;
  };
  ACode.initials = name => {
    const words = String(name).split(/[\s_-]+/).filter(Boolean);
    return ((words[0] || "?")[0] + (words.length > 1 ? words[1][0] : (words[0] || "")[1] || "")).toUpperCase();
  };
  ACode.relTime = ms => {
    if (!ms) return "";
    const minutes = Math.round((Date.now() - ms) / 60000);
    if (minutes < 1) return hyadeOSI18n.t("acode.time.now", "just now");
    if (minutes < 60) return hyadeOSI18n.t("acode.time.minutes", "{n} min ago", { n: minutes });
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hyadeOSI18n.t("acode.time.hours", "{n} h ago", { n: hours });
    const days = Math.round(hours / 24);
    if (days < 7) return hyadeOSI18n.t("acode.time.days", "{n} d ago", { n: days });
    return new Date(ms).toLocaleDateString(hyadeOSI18n.locale);
  };
  const FILE_ICONS = {
    html: ["html", "#ff8a4c"], htm: ["html", "#ff8a4c"], css: ["css", "#4cb0ff"], js: ["javascript", "#ffd54c"], mjs: ["javascript", "#ffd54c"], cjs: ["javascript", "#ffd54c"],
    json: ["data_object", "#ffcf6b"], md: ["article", "#a5adbf"], txt: ["description", "#a5adbf"], svg: ["shapes", "#ffb84d"],
    png: ["image", "#b48cff"], jpg: ["image", "#b48cff"], jpeg: ["image", "#b48cff"], gif: ["gif_box", "#b48cff"], webp: ["image", "#b48cff"], ico: ["image", "#b48cff"],
    mp3: ["music_note", "#ff5c9a"], wav: ["music_note", "#ff5c9a"], mp4: ["movie", "#ff5c9a"], webm: ["movie", "#ff5c9a"],
    woff: ["font_download", "#a5adbf"], woff2: ["font_download", "#a5adbf"], ttf: ["font_download", "#a5adbf"], zip: ["folder_zip", "#a5adbf"]
  };
  ACode.fileIcon = name => {
    const ext = String(name).split(".").pop().toLowerCase();
    const [glyph, color] = FILE_ICONS[ext] || ["draft", "#8b93a7"];
    const node = icon(glyph, "ficon");
    node.style.color = color;
    return node;
  };
  ACode.language = file => {
    const ext = String(file).split(".").pop().toLowerCase();
    return { html: "html", htm: "html", css: "css", js: "javascript", mjs: "javascript", cjs: "javascript", json: "json", md: "markdown", svg: "xml", xml: "xml", ts: "typescript" }[ext] || "plaintext";
  };
  ACode.languageName = id => ({ html: "HTML", css: "CSS", javascript: "JavaScript", json: "JSON", markdown: "Markdown", xml: "XML", typescript: "TypeScript", plaintext: hyadeOSI18n.t("acode.lang.text", "Plain text") }[id] || id);
  ACode.applyAccent = () => {
    document.documentElement.style.setProperty("--accent", ACode.settings.accent);
  };

  // ---------------------------------------------------------------- toasts
  ACode.toast = (kind, text, detail, ms) => {
    const glyph = { error: "error", ok: "check_circle", warn: "warning", info: "info" }[kind] || "info";
    const node = el("div.toast." + kind, { role: "status" }, icon(glyph), el("div", {}, text, detail ? el("small", {}, detail) : null));
    document.getElementById("toasts").appendChild(node);
    const close = () => { node.classList.add("out"); setTimeout(() => node.remove(), 260); };
    node.addEventListener("click", close);
    setTimeout(close, ms || (kind === "error" ? 7000 : 3500));
    return close;
  };
  ACode.fail = (error, what) => {
    const message = ACode.errorText(error);
    ACode.toast("error", what || message, what ? message : (error && error.output) || null);
  };
  ACode.errorText = error => {
    const code = error && error.code;
    if (code === "GIT_MISSING") return hyadeOSI18n.t("acode.git.missing", "Git isn't installed on this computer.");
    if (code === "ADMIN_ONLY") return hyadeOSI18n.t("acode.error.admin-only", "Only an administrator can do this.");
    if (code === "NOT_A_REPO") return hyadeOSI18n.t("acode.git.not-repo", "This project isn't a Git repository yet.");
    if (code === "NO_AUTHOR") return hyadeOSI18n.t("acode.git.no-author", "Git needs your name and email first.");
    if (code === "GIT_FAILED") return (error.output || "").split("\n").filter(Boolean).slice(-3).join("\n") || hyadeOSI18n.t("acode.git.failed", "Git couldn't do that.");
    return (error && error.message) || String(error);
  };

  // ---------------------------------------------------------------- progress in the status bar
  let busy = 0;
  ACode.busy = async (text, work) => {
    const bar = document.getElementById("sb-progress");
    busy++;
    document.getElementById("sb-progress-text").textContent = text;
    bar.classList.add("on");
    try { return await work(); } finally { if (--busy === 0) bar.classList.remove("on"); }
  };

  // ---------------------------------------------------------------- menus
  let openMenu = null;
  function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; document.removeEventListener("mousedown", outside, true); } }
  function outside(event) { if (openMenu && !openMenu.contains(event.target)) closeMenu(); }
  // items: { icon, label, kbd, action, danger, disabled } | "-" | { section }
  ACode.menu = (at, items) => {
    closeMenu();
    const menu = el("div.menu", { role: "menu" });
    const buttons = [];
    for (const item of items) {
      if (!item) continue;
      if (item === "-") { menu.append(el("div.menu-sep")); continue; }
      if (item.section) { menu.append(el("div.menu-label", {}, item.section)); continue; }
      const button = el("button.menu-item" + (item.danger ? ".danger" : ""), { role: "menuitem", disabled: item.disabled || null, onclick: () => { closeMenu(); item.action && item.action(); } },
        item.icon ? icon(item.icon) : el("span", { style: { width: "17px" } }), el("span", {}, item.label), item.kbd ? el("span.kbd", {}, item.kbd) : null);
      buttons.push(button);
      menu.append(button);
    }
    document.body.append(menu);
    let x, y;
    if (at instanceof Element) { const r = at.getBoundingClientRect(); x = r.left; y = r.bottom + 4; }
    else { x = at.x; y = at.y; }
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
    menu.style.top = (y + r.height > innerHeight - 8 ? Math.max(8, y - r.height - (at instanceof Element ? at.getBoundingClientRect().height + 8 : 0)) : y) + "px";
    openMenu = menu;
    setTimeout(() => document.addEventListener("mousedown", outside, true));
    let index = -1;
    menu.tabIndex = -1;
    menu.focus();
    menu.addEventListener("keydown", event => {
      if (event.key === "Escape") { closeMenu(); event.preventDefault(); }
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        index = (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons.forEach((b, i) => b.classList.toggle("active", i === index));
      } else if (event.key === "Enter" && buttons[index]) { event.preventDefault(); buttons[index].click(); }
    });
    return menu;
  };
  ACode.closeMenu = closeMenu;

  // ---------------------------------------------------------------- dialogs
  // Returns a promise for the value passed to close(); Escape and the scrim close with null.
  ACode.dialog = ({ title, body, buttons = [], cls = "", top = false, onOpen }) => new Promise(resolve => {
    const previous = document.activeElement;
    const scrim = el("div.scrim" + (top ? ".top" : ""));
    const box = el("div.dialog" + (cls ? "." + cls : ""), { role: "dialog", "aria-modal": "true" });
    let done = false;
    const close = value => {
      if (done) return;
      done = true;
      scrim.style.transition = "opacity .15s"; scrim.style.opacity = "0";
      setTimeout(() => scrim.remove(), 150);
      try { previous && previous.focus && previous.focus(); } catch (error) {}
      resolve(value === undefined ? null : value);
    };
    if (title) box.append(el("div.dialog-head", {}, el("h2", {}, title), el("button.icon-btn", { "aria-label": hyadeOSI18n.t("acode.common.close", "Close"), onclick: () => close(null) }, icon("close"))));
    const content = typeof body === "function" ? body(close) : body;
    if (content) box.append(content);
    if (buttons.length) {
      box.append(el("div.dialog-foot", {}, buttons.map(b => el("button.btn" + (b.primary ? ".primary" : "") + (b.danger ? ".danger" : ""), { id: b.id || null, onclick: () => b.onClick ? b.onClick(close) : close(b.value) }, b.label))));
    }
    scrim.append(box);
    scrim.addEventListener("mousedown", event => { if (event.target === scrim) close(null); });
    scrim.addEventListener("keydown", event => { if (event.key === "Escape") { event.stopPropagation(); close(null); } });
    document.body.append(scrim);
    setTimeout(() => { (box.querySelector("[autofocus]") || box.querySelector("input, textarea, button.primary, button")).focus(); onOpen && onOpen(box, close); });
  });
  ACode.confirm = (title, text, okLabel, danger) => ACode.dialog({
    title,
    body: el("div.dialog-body", {}, el("p", { style: { margin: 0, color: "var(--text-2)", lineHeight: 1.5 } }, text)),
    buttons: [{ label: hyadeOSI18n.t("acode.common.cancel", "Cancel"), value: false }, { label: okLabel, value: true, primary: !danger, danger }]
  }).then(Boolean);
  ACode.prompt = (title, label, value, validate) => ACode.dialog({
    title,
    body: close => {
      const input = el("input.field", { value: value || "", autofocus: true, spellcheck: "false" });
      const hint = el("div.hint");
      const submit = () => {
        const problem = validate ? validate(input.value) : null;
        if (problem) { hint.textContent = problem; hint.classList.add("error"); input.classList.add("invalid"); return; }
        close(input.value);
      };
      input.addEventListener("keydown", event => { if (event.key === "Enter") submit(); });
      input.addEventListener("input", () => { hint.textContent = ""; input.classList.remove("invalid"); });
      const dot = (value || "").lastIndexOf(".");
      setTimeout(() => input.setSelectionRange(0, dot > 0 ? dot : (value || "").length));
      ACode._promptSubmit = submit;
      return el("div.dialog-body", {}, el("label.label", {}, label), input, hint);
    },
    buttons: [{ label: hyadeOSI18n.t("acode.common.cancel", "Cancel"), value: null }, { label: hyadeOSI18n.t("acode.common.ok", "OK"), primary: true, onClick: () => ACode._promptSubmit() }]
  });

  // ---------------------------------------------------------------- actions and keymaps
  // An action has a title, an icon, run() and its shortcuts per keymap ({ acode, vscode }).
  // Search Everywhere lists them; the keyboard reaches them through the current keymap.
  const actions = new Map();
  ACode.actions = {
    register(id, spec) { actions.set(id, { id, ...spec }); },
    get: id => actions.get(id),
    all: () => [...actions.values()],
    run(id, ...args) {
      const action = actions.get(id);
      if (!action || (action.enabled && !action.enabled())) return false;
      Promise.resolve().then(() => action.run(...args)).catch(error => ACode.fail(error));
      return true;
    },
    keysFor(id) {
      const action = actions.get(id);
      const keys = action && action.keys && action.keys[ACode.settings.keymap];
      return keys ? [].concat(keys) : [];
    },
    label(id) { return ACode.actions.keysFor(id)[0] || ""; }
  };
  function comboOf(event) {
    const code = event.code || "";
    let key = code.startsWith("Key") ? code.slice(3) : code.startsWith("Digit") ? code.slice(5) : code.startsWith("Numpad") ? code.slice(6) :
      ({ Backquote: "`", Comma: ",", Period: ".", Slash: "/", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Backslash: "\\" })[code] || event.key;
    if (key === " ") key = "Space";
    if (["Control", "Shift", "Alt", "Meta"].includes(key)) return null;
    return [(event.ctrlKey || event.metaKey) && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", key.length === 1 ? key.toUpperCase() : key].filter(Boolean).join("+");
  }
  let lastShift = 0, shiftClean = false;
  ACode.keyboardEnabled = () => ACode.screen === "ide" && !document.querySelector(".scrim");
  window.addEventListener("keydown", event => {
    if (event.key === "Shift") { shiftClean = !event.repeat; return; }
    shiftClean = false;
    if (!ACode.keyboardEnabled()) return;
    const combo = comboOf(event);
    if (!combo) return;
    for (const action of actions.values()) {
      const keys = action.keys && action.keys[ACode.settings.keymap];
      if (!keys || ![].concat(keys).includes(combo)) continue;
      if (action.when && !action.when()) continue;
      event.preventDefault();
      event.stopPropagation();
      ACode.actions.run(action.id);
      return;
    }
  }, true);
  // Double Shift: Search Everywhere.
  window.addEventListener("keyup", event => {
    if (event.key !== "Shift" || !shiftClean) return;
    shiftClean = false;
    const now = Date.now();
    if (now - lastShift < 320 && ACode.keyboardEnabled()) { lastShift = 0; ACode.actions.run("search.everywhere"); }
    else lastShift = now;
  }, true);

  // ---------------------------------------------------------------- the project
  ACode.saveSettings = () => {
    ACode.storage.set(ACodeSettingsModel.KEY, ACode.settings);
    ACode.applyAccent();
    ACode.emit("settings");
  };
  ACode.recent = {
    list: () => (ACode.storage.get("acode.recent", []) || []).filter(item => item && typeof item.name === "string"),
    touch(name) {
      const list = ACode.recent.list().filter(item => item.name !== name);
      list.unshift({ name, openedAt: Date.now() });
      ACode.storage.set("acode.recent", list.slice(0, 20));
    },
    remove(name) { ACode.storage.set("acode.recent", ACode.recent.list().filter(item => item.name !== name)); }
  };
  ACode.validProjectName = name => {
    if (!name || !name.trim()) return hyadeOSI18n.t("acode.new.name-empty", "Give the project a name.");
    if (!P.validName(name)) return hyadeOSI18n.t("acode.new.name-bad", "Use letters, numbers, spaces, - and _ (no / \\ : * ? \" < > |, not starting with a dot).");
    return null;
  };
  ACode.applyAccent();
})();
