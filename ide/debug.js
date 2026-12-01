// The debugger: breakpoints in the editor's gutter, and a live session on the running app
// through the DevTools protocol. The app runs in a <webview> on the desktop (its own process),
// and hyadeOS's Electron side (launcher.js, hyadeos:acode-debug-*) relays the protocol for
// ACode previews only. Pausing stops the app, never the desktop or ACode.
(function () {
  "use strict";
  const { el, icon } = ACode;
  const BM = ACodeBreakpointsModel;
  let breakpoints = [];
  let session = null; // { id, webview, config, paused, frames, frameIndex, cdpIds: Map(key -> breakpointId), muted }
  let host = null, actionsHost = null, view = "debugger";
  const watchesKey = () => `acode.watches.${ACode.project.name}`;
  let watches = [];
  const consoleLines = el("div.console");

  // ---------------------------------------------------------------- bridge
  const desktop = () => ACode.P.desktopWindow();
  const bridge = () => { const d = desktop(); return d && d.hyadeOSElectron && d.hyadeOSElectron.acodeDebug; };
  // The bridge's listeners belong to the desktop page and outlive this ACode window, so they
  // are added once there and pass events to whichever ACode is open now.
  function hub() {
    const d = desktop();
    if (!d) return null;
    if (!d.__acodeDebugHub) {
      const handlers = new Set();
      d.__acodeDebugHub = handlers;
      const b = bridge();
      b.onEvent(data => handlers.forEach(fn => { try { fn("event", data); } catch (error) {} }));
      b.onDetach(data => handlers.forEach(fn => { try { fn("detach", data); } catch (error) {} }));
    }
    return d.__acodeDebugHub;
  }
  function onBridge(kind, data) {
    if (!session || data.id !== session.id) return;
    if (kind === "detach") { if (session) end(hyadeOSI18n.t("acode.debug.detached", "The debugger was disconnected.")); return; }
    const { method, params } = data;
    if (method === "Debugger.paused") paused(params);
    else if (method === "Debugger.resumed") resumed();
    else if (method === "Runtime.consoleAPICalled") log(params.type === "error" ? "error" : params.type === "warning" ? "warning" : "info", params.args.map(describe).join(" "));
    else if (method === "Runtime.exceptionThrown") { const d = params.exceptionDetails; log("error", (d.exception && d.exception.description) || d.text); }
  }
  const send = (method, params) => bridge().send(session.id, method, params || {});

  // ---------------------------------------------------------------- breakpoints in the editor
  async function loadBreakpoints() {
    breakpoints = BM.load(await ACode.P.readMeta(ACode.project, "breakpoints.json"));
    watches = ACode.storage.get(watchesKey(), []) || [];
    drawAll();
  }
  let persistTimer = null;
  function persist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => ACode.P.writeMeta(ACode.project, "breakpoints.json", BM.serialize(breakpoints)).catch(() => {}), 400);
  }
  function drawAll() { for (const rel of Object.keys(ACode.project.files)) draw(rel); render(); }
  function draw(rel) {
    const monaco = ACode.monaco;
    if (!monaco) return;
    ACode.Editor.decorate(rel, "breakpoints", breakpoints.filter(b => b.file === rel).map(b => ({
      range: new monaco.Range(b.line, 1, b.line, 1),
      options: {
        glyphMarginClassName: "acode-bp-glyph" + (b.condition ? " conditional" : "") + (b.enabled ? "" : " disabled"),
        glyphMarginHoverMessage: { value: b.condition ? hyadeOSI18n.t("acode.debug.bp-condition", "Breakpoint, when: {condition}", { condition: b.condition }) : hyadeOSI18n.t("acode.debug.bp", "Breakpoint") },
        stickiness: 1
      }
    })));
  }
  async function update(next, rel) {
    const before = breakpoints;
    breakpoints = next;
    draw(rel);
    persist();
    render();
    if (session) await syncCdp(before);
  }
  const toggle = (rel, line) => rel && rel in ACode.project.files && update(BM.toggle(breakpoints, rel, line), rel);
  async function editCondition(rel, line) {
    const bp = breakpoints.find(b => b.file === rel && b.line === line);
    const value = await ACode.prompt(hyadeOSI18n.t("acode.debug.condition-title", "Breakpoint condition"), hyadeOSI18n.t("acode.debug.condition-label", "Pause only when this is true (empty: always)"), bp ? bp.condition : "");
    if (value === null) return;
    const list = bp ? breakpoints : BM.toggle(breakpoints, rel, line);
    await update(BM.setCondition(list, rel, line, value.trim()), rel);
  }
  function gutterMenu(rel, line, mouse) {
    const bp = breakpoints.find(b => b.file === rel && b.line === line);
    ACode.menu({ x: mouse.event.browserEvent.clientX, y: mouse.event.browserEvent.clientY }, [
      { icon: bp ? "remove_circle" : "add_circle", label: bp ? hyadeOSI18n.t("acode.debug.remove-bp", "Remove breakpoint") : hyadeOSI18n.t("acode.debug.add-bp", "Add breakpoint"), action: () => toggle(rel, line) },
      { icon: "function", label: hyadeOSI18n.t("acode.debug.edit-condition", "Condition…"), action: () => editCondition(rel, line) },
      bp ? { icon: bp.enabled ? "toggle_off" : "toggle_on", label: bp.enabled ? hyadeOSI18n.t("acode.debug.disable-bp", "Disable") : hyadeOSI18n.t("acode.debug.enable-bp", "Enable"), action: () => update(BM.setEnabled(breakpoints, rel, line, !bp.enabled), rel) } : null
    ]);
  }

  // ---------------------------------------------------------------- the protocol side
  const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const urlRegex = rel => `^https?://[^/]+/acode-preview/${escapeRe(encodeURIComponent(ACode.project.name))}/${escapeRe(rel.split("/").map(encodeURIComponent).join("/"))}(\\?.*)?$`;
  const bpKey = b => `${b.file}:${b.line}:${b.condition}:${b.enabled}`;
  async function syncCdp(before) {
    const wanted = new Map(breakpoints.filter(b => b.enabled).map(b => [bpKey(b), b]));
    for (const [key, id] of [...session.cdpIds]) {
      if (!wanted.has(key)) { session.cdpIds.delete(key); await send("Debugger.removeBreakpoint", { breakpointId: id }).catch(() => {}); }
    }
    for (const [key, b] of wanted) {
      if (session.cdpIds.has(key)) continue;
      try {
        const result = await send("Debugger.setBreakpointByUrl", { urlRegex: urlRegex(b.file), lineNumber: b.line - 1, condition: b.condition || undefined });
        session.cdpIds.set(key, result.breakpointId);
      } catch (error) { log("warning", hyadeOSI18n.t("acode.debug.bp-failed", "Couldn't set the breakpoint at {where}", { where: `${b.file}:${b.line}` })); }
    }
  }

  function webContentsId(webview) {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const tryNow = () => {
        try { const id = webview.getWebContentsId(); if (id) return resolve(id); } catch (error) {}
        if (Date.now() - started > 15000) return reject(new Error(hyadeOSI18n.t("acode.debug.no-webview", "The app window didn't start.")));
        setTimeout(tryNow, 120);
      };
      tryNow();
    });
  }
  // The webview starts on about:blank; the debugger may only attach once the preview is in it.
  function domReady(webview) {
    return new Promise((resolve, reject) => {
      const isPreview = () => { try { return webview.getURL().includes("/acode-preview/"); } catch (error) { return false; } };
      if (isPreview()) return resolve();
      const done = () => { if (!isPreview()) return; cleanup(); resolve(); };
      const cleanup = () => { webview.removeEventListener("dom-ready", done); clearTimeout(timer); };
      const timer = setTimeout(() => { cleanup(); isPreview() ? resolve() : reject(new Error(hyadeOSI18n.t("acode.debug.no-webview", "The app window didn't start."))); }, 15000);
      webview.addEventListener("dom-ready", done);
    });
  }

  async function start(config) {
    if (!bridge()) throw new Error(hyadeOSI18n.t("acode.debug.unavailable", "Debugging needs the hyadeOS app (it isn't available in a web browser)."));
    if (session) await stop();
    const h = hub();
    h.add(onBridge);
    consoleLines.innerHTML = "";
    ACode.tools.show("debug", false);
    const preview = await ACode.Run.start(config, { debug: true });
    if (!preview || !preview.webview) throw new Error(hyadeOSI18n.t("acode.debug.unavailable", "Debugging needs the hyadeOS app (it isn't available in a web browser)."));
    log("muted", hyadeOSI18n.t("acode.debug.connecting", "Connecting to {page}…", { page: config.entry }));
    await domReady(preview.webview);
    const id = await webContentsId(preview.webview);
    session = { id, webview: preview.webview, config, paused: false, frames: [], frameIndex: 0, cdpIds: new Map(), muted: false };
    await bridge().attach(id);
    await send("Debugger.enable");
    await send("Runtime.enable");
    await syncCdp([]);
    log("ok", hyadeOSI18n.t("acode.debug.connected", "Debugger connected. Reloading the page so breakpoints in startup code are hit."));
    await send("Page.reload", { ignoreCache: true });
    render();
    ACode.emit("run-state");
  }
  async function stop() {
    if (!session) return;
    const s = session;
    end(hyadeOSI18n.t("acode.debug.stopped", "Debugging stopped."));
    try { await bridge().detach(s.id); } catch (error) {}
  }
  function end(message) {
    if (!session) return;
    session = null;
    ACode.Editor.clearDecorations("paused");
    const h = hub();
    if (h) h.delete(onBridge);
    log("muted", message);
    render();
    ACode.emit("run-state");
  }

  function paused(params) {
    session.paused = true;
    session.frames = params.callFrames.map(frame => {
      const where = ACode.P.locate({ file: frame.url, line: frame.location.lineNumber + 1, col: frame.location.columnNumber + 1 });
      return { ...frame, rel: where.project === ACode.project.name ? where.file : null, line: frame.location.lineNumber + 1, col: frame.location.columnNumber + 1 };
    });
    session.frameIndex = Math.max(0, session.frames.findIndex(f => f.rel));
    session.scopeCache = new Map();
    ACode.tools.show("debug", false);
    view = "debugger";
    selectFrame(session.frameIndex);
    const reason = params.reason === "exception" || params.reason === "promiseRejection" ? hyadeOSI18n.t("acode.debug.paused-exception", "Paused on an exception") : hyadeOSI18n.t("acode.debug.paused", "Paused");
    log("warning", `${reason}${session.frames[0] ? ` · ${frameName(session.frames[0])}` : ""}`);
    try { window.focus(); } catch (error) {}
  }
  function resumed() {
    if (!session) return;
    session.paused = false;
    session.frames = [];
    ACode.Editor.clearDecorations("paused");
    render();
  }
  function selectFrame(index) {
    session.frameIndex = index;
    const frame = session.frames[index];
    ACode.Editor.clearDecorations("paused");
    if (frame && frame.rel && frame.rel in ACode.project.files) {
      ACode.Editor.open(frame.rel, { line: frame.line, col: frame.col, flash: false });
      ACode.Editor.decorate(frame.rel, "paused", [{ range: new ACode.monaco.Range(frame.line, 1, frame.line, 1), options: { isWholeLine: true, className: "acode-paused-line", glyphMarginClassName: "acode-paused-glyph" } }]);
    }
    render();
  }
  const frameName = frame => frame.functionName || hyadeOSI18n.t("acode.debug.anonymous", "(anonymous)");

  const command = method => async () => {
    if (!session || (!session.paused && method !== "Debugger.pause")) return;
    await send(method);
  };
  const resume = command("Debugger.resume");
  const stepOver = command("Debugger.stepOver");
  const stepInto = command("Debugger.stepInto");
  const stepOut = command("Debugger.stepOut");
  const pause = command("Debugger.pause");
  async function toggleMute() {
    if (!session) return;
    session.muted = !session.muted;
    await send("Debugger.setBreakpointsActive", { active: !session.muted });
    render();
  }

  // ---------------------------------------------------------------- values
  function describe(remote) {
    if (!remote) return "undefined";
    if (remote.type === "string") return JSON.stringify(remote.value);
    if ("value" in remote && remote.type !== "object") return String(remote.value);
    if (remote.unserializableValue) return remote.unserializableValue;
    if (remote.subtype === "null") return "null";
    if (remote.type === "undefined") return "undefined";
    return remote.description || remote.className || remote.type;
  }
  const valueClass = remote => !remote ? "undefined" : remote.subtype === "null" ? "null" : remote.type;
  async function properties(objectId) {
    const result = await send("Runtime.getProperties", { objectId, ownProperties: true, generatePreview: false });
    return (result.result || []).filter(p => p.value || p.get).map(p => ({ name: p.name, value: p.value || { type: "accessor", description: "(…)" } })).slice(0, 500);
  }
  function varRow(name, remote, depth, removable) {
    const expandable = remote && remote.objectId && remote.type === "object" || (remote && remote.type === "function" && remote.objectId && false);
    const row = el("div.var-row", { style: { paddingLeft: 8 + depth * 14 + "px" } },
      expandable ? icon("chevron_right", "twisty") : el("span", { style: { width: "16px", flex: "none" } }),
      el("span.k", {}, name), el("span", { style: { color: "var(--text-3)" } }, " = "),
      el("span.v." + valueClass(remote), { title: describe(remote) }, describe(remote)),
      removable ? el("button.icon-btn.x", { style: { width: "20px", height: "20px" }, onclick: removable }, icon("close")) : null);
    const wrap = el("div", {}, row);
    if (expandable) {
      let box = null;
      row.querySelector(".twisty").addEventListener("click", async () => {
        if (box) { box.remove(); box = null; row.classList.remove("open"); return; }
        row.classList.add("open");
        box = el("div");
        wrap.append(box);
        try { for (const p of await properties(remote.objectId)) box.append(varRow(p.name, p.value, depth + 1)); }
        catch (error) { box.append(el("div.var-row", { style: { paddingLeft: 30 + depth * 14 + "px", color: "var(--text-3)" } }, hyadeOSI18n.t("acode.debug.gone", "(not available any more)"))); }
      });
    }
    return wrap;
  }
  async function evaluate(expression) {
    const frame = session && session.paused && session.frames[session.frameIndex];
    const result = frame
      ? await send("Debugger.evaluateOnCallFrame", { callFrameId: frame.callFrameId, expression, generatePreview: false, silent: true })
      : await send("Runtime.evaluate", { expression, generatePreview: false, silent: true, replMode: true });
    if (result.exceptionDetails) throw new Error((result.exceptionDetails.exception && result.exceptionDetails.exception.description) || result.exceptionDetails.text);
    return result.result;
  }
  function log(kind, text) {
    consoleLines.append(el("div.line." + kind, {}, el("span", { style: { width: "6px", flex: "none" } }), el("div", {}, text)));
    while (consoleLines.childElementCount > 1000) consoleLines.firstChild.remove();
    consoleLines.parentElement && (consoleLines.parentElement.scrollTop = consoleLines.parentElement.scrollHeight);
  }

  // ---------------------------------------------------------------- the Debug window
  function render() {
    if (actionsHost) {
      const on = !!session, isPaused = on && session.paused;
      actionsHost.querySelectorAll("[data-dbg]").forEach(button => {
        const needs = button.dataset.dbg;
        button.disabled = needs === "session" ? !on : needs === "paused" ? !isPaused : needs === "running" ? !(on && !isPaused) : false;
      });
      const mute = actionsHost.querySelector("[data-mute]");
      if (mute) mute.classList.toggle("on", !!(session && session.muted));
    }
    if (!host) return;
    host.innerHTML = "";
    if (view === "breakpoints") return renderBreakpoints();
    const state = el("div.debug-state" + (session ? session.paused ? ".paused" : ".running" : ""), {}, el("i"),
      session ? session.paused ? hyadeOSI18n.t("acode.debug.state-paused", "Paused") : hyadeOSI18n.t("acode.debug.state-running", "Running") : hyadeOSI18n.t("acode.debug.state-off", "Not debugging"));
    const frames = el("div.debug-col", {}, el("h4", {}, icon("stacks"), hyadeOSI18n.t("acode.debug.frames", "Call stack"), el("span", { style: { flex: 1 } }), state), el("div.body"));
    const vars = el("div.debug-col", {}, el("h4", {}, icon("data_object"), hyadeOSI18n.t("acode.debug.variables", "Variables")), el("div.body"));
    const cons = el("div.debug-col", {}, el("h4", {}, icon("terminal"), hyadeOSI18n.t("acode.debug.console", "Console")), el("div.body"));
    host.append(el("div.debug-grid", {}, frames, vars, cons));
    const frameBody = frames.querySelector(".body"), varBody = vars.querySelector(".body"), consBody = cons.querySelector(".body");
    if (!session) {
      frameBody.append(el("div.tool-empty", {}, ACode.caps.debug
        ? hyadeOSI18n.t("acode.debug.hint", "Click in the gutter to add a breakpoint, then press Debug.")
        : hyadeOSI18n.t("acode.debug.unavailable", "Debugging needs the hyadeOS app (it isn't available in a web browser).")));
    } else if (!session.paused) {
      frameBody.append(el("div.tool-empty", {}, hyadeOSI18n.t("acode.debug.running-hint", "The app is running. It pauses at a breakpoint, or press Pause.")));
    } else {
      session.frames.forEach((frame, i) => frameBody.append(el("div.frame-row" + (i === session.frameIndex ? ".on" : ""), { onclick: () => selectFrame(i), style: { opacity: frame.rel ? 1 : 0.55 } },
        icon(i === 0 ? "play_arrow" : "subdirectory_arrow_right"), el("span.fn", {}, frameName(frame)), el("span.loc", {}, frame.rel ? `${frame.rel}:${frame.line}` : hyadeOSI18n.t("acode.debug.external", "outside the project")))));
    }
    // Watches first, then the scopes of the selected frame.
    const watchInput = el("input.field", { placeholder: hyadeOSI18n.t("acode.debug.add-watch", "Add a watch (an expression)…"), style: { height: "28px", margin: "4px 8px 6px", width: "calc(100% - 16px)", fontFamily: "var(--mono)", fontSize: "12px" },
      onkeydown: event => { if (event.key === "Enter" && event.target.value.trim()) { watches.push(event.target.value.trim()); ACode.storage.set(watchesKey(), watches); render(); } } });
    varBody.append(watchInput);
    const watchBox = el("div");
    varBody.append(watchBox);
    watches.forEach((expression, i) => {
      const remove = () => { watches.splice(i, 1); ACode.storage.set(watchesKey(), watches); render(); };
      if (!session) { watchBox.append(varRow(expression, { type: "undefined", description: "—" }, 0, remove)); return; }
      const slot = el("div");
      watchBox.append(slot);
      evaluate(expression).then(value => slot.append(varRow(expression, value, 0, remove)))
        .catch(error => slot.append(varRow(expression, { type: "string", value: error.message, description: error.message }, 0, remove)));
    });
    if (session && session.paused) {
      const frame = session.frames[session.frameIndex];
      for (const scope of (frame ? frame.scopeChain : [])) {
        const name = { local: hyadeOSI18n.t("acode.debug.scope-local", "Local"), closure: hyadeOSI18n.t("acode.debug.scope-closure", "Closure"), block: hyadeOSI18n.t("acode.debug.scope-block", "Block"), global: hyadeOSI18n.t("acode.debug.scope-global", "Global"), script: hyadeOSI18n.t("acode.debug.scope-script", "Script"), catch: "catch", with: "with", module: "Module" }[scope.type] || scope.type;
        const row = varRow(name + (scope.name ? ` (${scope.name})` : ""), { type: "object", objectId: scope.object.objectId, description: "" }, 0);
        varBody.append(row);
        if (scope.type !== "global") row.querySelector(".twisty").click();
      }
      if (frame && frame.this && frame.this.type === "object") varBody.append(varRow("this", frame.this, 0));
    }
    consBody.append(consoleLines);
    cons.append(el("div.console-input", {}, icon("chevron_right"), el("input", {
      placeholder: hyadeOSI18n.t("acode.debug.eval", "Evaluate…"), disabled: !session || null,
      onkeydown: async event => {
        if (event.key !== "Enter" || !event.target.value.trim()) return;
        const expression = event.target.value.trim();
        event.target.value = "";
        log("muted", "› " + expression);
        try { log("info", describe(await evaluate(expression))); } catch (error) { log("error", error.message); }
      }
    })));
    consBody.scrollTop = consBody.scrollHeight;
  }
  function renderBreakpoints() {
    if (!breakpoints.length) { host.append(el("div.tool-empty", {}, icon("radio_button_unchecked"), hyadeOSI18n.t("acode.debug.no-bps", "No breakpoints. Click in the editor's gutter to add one."))); return; }
    const list = el("div.list");
    for (const b of breakpoints) {
      list.append(el("div.list-item", { style: { paddingLeft: "10px" }, onclick: () => ACode.Editor.open(b.file, { line: b.line }) },
        el("button.icon-btn", { style: { width: "22px", height: "22px" }, onclick: event => { event.stopPropagation(); update(BM.setEnabled(breakpoints, b.file, b.line, !b.enabled), b.file); } }, icon(b.enabled ? "check_box" : "check_box_outline_blank")),
        el("span.msg", {}, `${b.file}:${b.line}`), b.condition ? el("span.chip", {}, icon("function"), b.condition) : null,
        el("button.icon-btn", { style: { width: "22px", height: "22px" }, title: hyadeOSI18n.t("acode.debug.remove-bp", "Remove breakpoint"), onclick: event => { event.stopPropagation(); update(BM.toggle(breakpoints, b.file, b.line), b.file); } }, icon("close"))));
    }
    host.append(list);
  }

  ACode.Debugger = {
    start, stop, resume, isActive: () => !!session, isPaused: () => !!(session && session.paused),
    previewClosed: () => { if (session) stop(); }, toggle, breakpoints: () => breakpoints
  };

  ACode.tools.register("debug", {
    side: "bottom", icon: "bug_report", order: 30,
    title: () => hyadeOSI18n.t("acode.tool.debug", "Debug"),
    keys: { acode: "Alt+5", vscode: "Ctrl+Shift+D" },
    mount({ content, tabs, actions }) {
      host = el("div.tool-pane");
      content.append(host);
      actionsHost = actions;
      const b = (glyph, title, needs, action, extra) => el("button.icon-btn", { title, dataset: { dbg: needs, ...(extra || {}) }, onclick: () => ACode.actions.run(action) }, icon(glyph));
      actions.append(
        b("resume", hyadeOSI18n.t("acode.debug.resume", "Resume"), "paused", "debug.resume"),
        b("pause", hyadeOSI18n.t("acode.debug.pause", "Pause"), "running", "debug.pause"),
        b("redo", hyadeOSI18n.t("acode.debug.step-over", "Step over"), "paused", "debug.over"),
        b("south", hyadeOSI18n.t("acode.debug.step-into", "Step into"), "paused", "debug.into"),
        b("north", hyadeOSI18n.t("acode.debug.step-out", "Step out"), "paused", "debug.out"),
        b("stop", hyadeOSI18n.t("acode.toolbar.stop", "Stop"), "session", "run.stop"),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.debug.mute", "Mute breakpoints"), dataset: { mute: "1", dbg: "session" }, onclick: () => toggleMute() }, icon("motion_photos_off")));
      const pick = id => { view = id; ACode.tools.tabs(tabs, [{ id: "debugger", label: hyadeOSI18n.t("acode.debug.tab-debugger", "Debugger") }, { id: "breakpoints", label: hyadeOSI18n.t("acode.debug.tab-breakpoints", "Breakpoints") }], view, pick); render(); };
      pick(view);
    }
  });
  const A = ACode.actions;
  const whenPaused = () => !!(session && session.paused);
  A.register("debug.resume", { title: () => hyadeOSI18n.t("acode.debug.resume", "Resume"), icon: "resume", keys: { acode: "F9", vscode: "F5" }, when: whenPaused, run: resume });
  A.register("debug.pause", { title: () => hyadeOSI18n.t("acode.debug.pause", "Pause"), icon: "pause", when: () => !!session && !session.paused, run: pause });
  A.register("debug.over", { title: () => hyadeOSI18n.t("acode.debug.step-over", "Step over"), icon: "redo", keys: { acode: "F8", vscode: "F10" }, when: whenPaused, run: stepOver });
  A.register("debug.into", { title: () => hyadeOSI18n.t("acode.debug.step-into", "Step into"), icon: "south", keys: { acode: "F7", vscode: "F11" }, when: whenPaused, run: stepInto });
  A.register("debug.out", { title: () => hyadeOSI18n.t("acode.debug.step-out", "Step out"), icon: "north", keys: { acode: "Shift+F8", vscode: "Shift+F11" }, when: whenPaused, run: stepOut });
  A.register("debug.toggle-bp", {
    title: () => hyadeOSI18n.t("acode.debug.toggle-bp", "Toggle breakpoint"), icon: "radio_button_checked", keys: { acode: "Ctrl+F8", vscode: "F9" },
    run: () => { const rel = ACode.Editor.current(); const pos = ACode.editor && ACode.editor.getPosition(); if (rel && pos) toggle(rel, pos.lineNumber); }
  });

  ACode.on("project", () => { if (session) stop(); loadBreakpoints().catch(() => {}); });
  ACode.on("monaco-ready", () => {
    ACode.Editor.onGutterClick((rel, line, mouse) => {
      if (mouse.event.rightButton) gutterMenu(rel, line, mouse);
      else if (mouse.event.shiftKey) editCondition(rel, line);
      else toggle(rel, line);
    });
    ACode.Editor.onDidChangeContent((rel, event) => {
      if (!event || !event.changes || !breakpoints.some(b => b.file === rel)) { if (event && event.reload) draw(rel); return; }
      let next = breakpoints;
      for (const change of event.changes) {
        const removed = change.range.endLineNumber - change.range.startLineNumber;
        const added = (change.text.match(/\n/g) || []).length;
        if (added !== removed) next = BM.shiftForEdit(next, rel, change.range.startLineNumber, added - removed);
      }
      if (next !== breakpoints) { breakpoints = next; draw(rel); persist(); render(); }
    });
  });
  ACode.on("file-renamed", ({ from, to }) => { breakpoints = BM.renameFile(breakpoints, from, to); persist(); drawAll(); });
  window.addEventListener("pagehide", () => { const d = desktop(); if (d && d.__acodeDebugHub) d.__acodeDebugHub.delete(onBridge); if (session) { try { bridge().detach(session.id); } catch (error) {} } });
})();
