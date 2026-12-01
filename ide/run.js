// The Run tool window: the running app's output (errors and console warnings reported by
// acode-preview-reporter.js on the "acode-runtime" channel), the last build, and Git's
// network output. Runtime errors also go to Problems.
(function () {
  "use strict";
  const { el, icon } = ACode;
  const consoles = { run: null, build: null, git: null };
  let current = "run", host = null, tabsHost = null;
  let running = null; // { project, config, startedAt, debug }
  let channel = null, watch = null;
  const KIND = { error: "error", rejection: "error", resource: "error", "console-error": "error", "console-warn": "warning" };

  function consoleFor(id) {
    if (!consoles[id]) consoles[id] = el("div.console");
    return consoles[id];
  }
  function print(id, kind, text, loc) {
    const box = consoleFor(id);
    const glyph = { error: "error", warning: "warning", ok: "check_circle", info: "info", muted: null, run: "play_arrow" }[kind];
    const line = el("div.line." + (kind === "run" ? "ok" : kind), {}, glyph ? icon(glyph) : el("span", { style: { width: "14px", flex: "none" } }));
    const body = el("div", {}, text);
    if (loc && loc.file) body.append("  ", el("a", { onclick: () => ACode.Editor.open(loc.file, { line: loc.line, col: loc.col }) }, `${loc.file}:${loc.line || 1}:${loc.col || 1}`));
    line.append(body);
    box.append(line);
    while (box.childElementCount > 2000) box.firstChild.remove();
    if (id === current && host) host.scrollTop = host.scrollHeight;
  }
  function clear(id) { consoleFor(id).innerHTML = ""; }
  function showTab(id) {
    current = id;
    if (!host) return;
    host.innerHTML = "";
    host.append(consoleFor(id));
    host.scrollTop = host.scrollHeight;
    ACode.tools.tabs(tabsHost, [
      { id: "run", label: hyadeOSI18n.t("acode.run.tab-run", "Run") },
      { id: "build", label: hyadeOSI18n.t("acode.run.tab-build", "Build") },
      { id: "git", label: hyadeOSI18n.t("acode.run.tab-git", "Git") }], current, showTab);
  }
  function reveal(id) { ACode.tools.show("run", false); showTab(id); }

  // ---------------------------------------------------------------- running
  function listen() {
    if (channel) return;
    channel = new BroadcastChannel(ACode.P.CHANNEL);
    channel.onmessage = event => report(event.data);
  }
  function report(data) {
    if (!running || !data || !ACode.project) return;
    const where = ACode.P.locate(data);
    if (where.project !== running.project) return;
    if (data.kind === "load") {
      print("run", "muted", running.loads++ ? hyadeOSI18n.t("acode.run.reloaded", "↻ The page reloaded.") : hyadeOSI18n.t("acode.run.loaded", "The page loaded."));
      return;
    }
    const severity = KIND[data.kind] || "error";
    const file = where.file || running.config.entry;
    const found = data.kind === "resource" ? ACode.P.resourceLine(ACode.project.files[file], data) : null;
    const loc = { file, line: (found && found.line) || where.line || 1, col: (found && found.col) || where.col || 1 };
    print("run", severity, data.message, loc);
    if (file in ACode.project.files) ACode.Problems.addRuntime({ ...loc, severity, message: data.message, source: data.kind.replace("console-", "console.") });
    ACode.tools.badge("run", ++running.errors, "error");
  }
  async function start(config, { debug = false } = {}) {
    listen();
    if (running) stopWatching();
    ACode.Problems.clearRuntime();
    clear("run");
    ACode.tools.badge("run", 0);
    running = { project: ACode.project.name, config, startedAt: Date.now(), debug, errors: 0, loads: 0 };
    const problems = (await ACode.P.check({ ...ACode.project })).filter(p => p.severity === "error" && p.source !== "js");
    reveal("run");
    print("run", "run", hyadeOSI18n.t("acode.run.started", "Running {name} ({page})", { name: ACode.project.name, page: config.entry + (config.query || "") }));
    if (problems.length) print("run", "warning", hyadeOSI18n.t("acode.run.with-errors", "The project has {n} error(s): it may not work as expected.", { n: problems.length }));
    const preview = ACode.P.openPreview(ACode.project.name, { entry: config.entry, query: config.query, debug });
    running.preview = preview;
    watch = setInterval(() => {
      if (!running || Date.now() - running.startedAt < 2500) return;
      if (!ACode.P.isPreviewOpen(running.project)) {
        print("run", "muted", hyadeOSI18n.t("acode.run.closed", "The app window was closed."));
        finish();
      }
    }, 800);
    ACode.emit("run-state");
    return preview;
  }
  function stopWatching() { clearInterval(watch); watch = null; }
  function finish() {
    stopWatching();
    if (running && running.debug && ACode.Debugger) ACode.Debugger.previewClosed();
    running = null;
    ACode.emit("run-state");
  }
  function stop() {
    if (!running) return;
    const name = running.project;
    print("run", "muted", hyadeOSI18n.t("acode.run.stopped", "Stopped."));
    finish();
    try { ACode.P.closePreview(name); } catch (error) {}
  }
  const runEntry = rel => ACode.RunConfig.prepare().then(() => start({ name: rel, entry: rel, query: "" }));

  // ---------------------------------------------------------------- building
  async function build() {
    reveal("build");
    clear("build");
    print("build", "info", hyadeOSI18n.t("acode.build.started", "Building {name}…", { name: ACode.project.name }));
    const result = await ACode.busy(hyadeOSI18n.t("acode.build.busy", "Building"), () => ACode.P.build({ ...ACode.project }));
    for (const p of result.problems.filter(p => p.severity !== "info")) print("build", p.severity, p.message, p);
    ACode.Problems.setBuild(result.problems.filter(p => p.source !== "js"));
    if (!result.ok) {
      const errors = result.problems.filter(p => p.severity === "error").length;
      print("build", "error", hyadeOSI18n.t("acode.build.failed", "Build failed: {n} error(s). Fix them and build again.", { n: errors }));
      ACode.toast("error", hyadeOSI18n.t("acode.build.failed-short", "Build failed"), hyadeOSI18n.t("acode.build.see-problems", "See Problems for what to fix."));
      return result;
    }
    const size = result.size > 1024 * 1024 ? `${(result.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(result.size / 1024))} KB`;
    print("build", "ok", hyadeOSI18n.t("acode.build.done", "Built {path} ({count} files, {size})", { path: result.output.replace(/^\/home/, "~"), count: result.count, size }));
    ACode.toast("ok", hyadeOSI18n.t("acode.build.done-short", "Build finished"), result.output.replace(/^\/home/, "~"));
    return result;
  }

  ACode.Run = { start, stop, build, runEntry, print, clear, reveal, isRunning: () => !!running, running: () => running };

  ACode.tools.register("run", {
    side: "bottom", icon: "play_circle", order: 20,
    title: () => hyadeOSI18n.t("acode.tool.run", "Run"),
    keys: { acode: "Alt+4", vscode: "Ctrl+Shift+U" },
    mount({ content, tabs, actions }) {
      host = el("div.tool-pane");
      tabsHost = tabs;
      content.append(host);
      actions.append(
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.run.rerun", "Run again"), onclick: () => ACode.actions.run("run.run") }, icon("replay")),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.run.clear", "Clear"), onclick: () => clear(current) }, icon("block")));
      showTab(current);
    },
    onShow: () => ACode.tools.badge("run", 0)
  });
  ACode.on("project", () => { if (running) stop(); for (const id of Object.keys(consoles)) clear(id); });
})();
