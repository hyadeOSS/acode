// Problems: what's wrong, wherever it was found. Monaco's own checks arrive as markers;
// `check`, the running app, the build and Git conflicts arrive here and are drawn back into
// the editor as markers too. The Problems window lists them by file; a click jumps there.
(function () {
  "use strict";
  const { el, icon } = ACode;
  const store = ACode.problems;
  let host = null, filter = "all", checkTimer = null, runtimeTimer = null;
  const pendingRuntime = [];
  const SEVERITY = sev => sev === "error" ? 8 : sev === "warning" ? 4 : 2;

  // Monaco markers -> store. JS type-checking finds plenty in plain browser code that runs
  // fine (a global from another <script>, a DOM type it can't know), so only syntax errors
  // (TS codes below 2000) stay errors; the rest are warnings.
  function fromMonaco() {
    const monaco = ACode.monaco;
    const list = [];
    for (const marker of monaco.editor.getModelMarkers({})) {
      if (String(marker.owner).startsWith("acode-") || marker.severity < 2) continue;
      const rel = ACode.Editor.relOf(monaco.editor.getModel(marker.resource));
      if (!rel) continue;
      let severity = marker.severity === 8 ? "error" : marker.severity === 4 ? "warning" : "info";
      const code = typeof marker.code === "object" && marker.code ? Number(marker.code.value) : Number(marker.code);
      if (severity === "error" && (marker.owner === "javascript" || marker.owner === "typescript") && code >= 2000) severity = "warning";
      list.push({ file: rel, line: marker.startLineNumber, col: marker.startColumn, endLine: marker.endLineNumber, endCol: marker.endColumn, severity, message: marker.message, source: marker.owner === "javascript" ? "js" : marker.owner });
    }
    store.set("monaco", list);
  }

  // Our sources -> Monaco markers and gutter marks.
  function toMonaco() {
    const monaco = ACode.monaco;
    if (!monaco || !ACode.project) return;
    const groups = {};
    for (const p of store.all()) if (p.origin !== "monaco") (groups[p.origin] = groups[p.origin] || {}, groups[p.origin][p.file] = groups[p.origin][p.file] || []).push(p);
    for (const model of monaco.editor.getModels()) {
      const rel = ACode.Editor.relOf(model);
      if (!rel) continue;
      for (const origin of ["check", "runtime", "build", "git"]) {
        const items = (groups[origin] && groups[origin][rel]) || [];
        monaco.editor.setModelMarkers(model, "acode-" + origin, items.map(p => {
          const line = Math.min(Math.max(1, p.line), model.getLineCount());
          const end = model.getLineMaxColumn(line);
          return { severity: SEVERITY(p.severity), message: p.message, source: p.source, startLineNumber: line, startColumn: Math.min(p.col || 1, end), endLineNumber: line, endColumn: p.col && p.col < end ? end : end };
        }));
      }
      const marks = store.all().filter(p => p.file === rel && p.severity !== "info");
      const byLine = new Map();
      for (const p of marks) if (!byLine.has(p.line) || p.severity === "error") byLine.set(p.line, p.severity);
      ACode.Editor.decorate(rel, "problems", [...byLine].map(([line, severity]) => ({
        range: new monaco.Range(line, 1, line, 1),
        options: { glyphMarginClassName: severity === "error" ? "acode-err-glyph" : "acode-warn-glyph", glyphMarginHoverMessage: { value: marks.filter(p => p.line === line).map(p => p.message).join("\n\n") }, stickiness: 1 }
      })));
    }
  }

  function render() {
    const counts = store.counts();
    document.getElementById("sb-errors").textContent = counts.errors;
    document.getElementById("sb-warnings").textContent = counts.warnings;
    ACode.tools.badge("problems", counts.errors || counts.warnings, counts.errors ? "error" : "warn");
    if (!host) return;
    const groups = store.byFile();
    const files = Object.keys(groups).filter(file => groups[file].some(match));
    host.innerHTML = "";
    if (!files.length) {
      host.append(el("div.tool-empty", {}, icon("check_circle"), el("span", {}, filter === "all" ? hyadeOSI18n.t("acode.problems.none", "No problems found. Nice.") : hyadeOSI18n.t("acode.problems.none-filtered", "Nothing here with this filter."))));
      return;
    }
    const list = el("div.list");
    for (const file of files) {
      const items = groups[file].filter(match);
      const body = el("div");
      const head = el("div.list-group", { onclick: () => { body.classList.toggle("hidden"); head.querySelector(".twisty").style.transform = body.classList.contains("hidden") ? "" : "rotate(90deg)"; } },
        Object.assign(icon("chevron_right", "twisty"), { style: "transform:rotate(90deg);font-size:16px;color:var(--text-3);transition:transform .15s" }), ACode.fileIcon(file), el("span", {}, file), el("span.count", {}, String(items.length)));
      for (const p of items) {
        body.append(el("div.list-item", { title: p.message, onclick: () => ACode.Editor.open(p.file, { line: p.line, col: p.col }) },
          icon(p.severity === "error" ? "error" : p.severity === "warning" ? "warning" : "info", "sev." + p.severity),
          el("span.msg", {}, p.message), el("span.where", {}, `${p.source ? p.source + "  " : ""}${p.line}:${p.col}`)));
      }
      list.append(head, body);
    }
    host.append(list);
  }
  const match = p => filter === "all" || (filter === "errors" ? p.severity === "error" : filter === "current" ? p.file === ACode.Editor.current() : true);

  // `check` after saving (debounced). Its JS syntax errors duplicate Monaco's, so they're left out.
  function scheduleCheck() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(async () => {
      if (!ACode.project) return;
      try {
        const files = {};
        for (const rel of Object.keys(ACode.project.files)) { const m = ACode.Editor.model(rel); files[rel] = m ? m.getValue() : ACode.project.files[rel]; }
        const problems = await ACode.P.check({ ...ACode.project, files });
        store.set("check", problems.filter(p => p.source !== "js"));
      } catch (error) { console.warn("[acode] check", error); }
    }, 500);
  }
  // <<<<<<< ======= >>>>>>> left from a merge are errors until they're gone.
  function scanConflicts(rel) {
    const m = ACode.Editor.model(rel);
    if (!m) return;
    const found = [];
    m.getLinesContent().forEach((text, i) => {
      if (/^(<{7}|>{7})( |$)/.test(text) || text === "=======") found.push({ file: rel, line: i + 1, col: 1, severity: "error", message: hyadeOSI18n.t("acode.problems.conflict", "Merge conflict marker: keep the lines you want, then remove the markers."), source: "git" });
    });
    const others = store.all().filter(p => p.origin === "git" && p.file !== rel);
    store.set("git", [...others, ...found]);
  }

  ACode.Problems = {
    setRuntime(list) { store.set("runtime", list); },
    // Batched: a preview that reports in a loop updates the list a few times a second, not per report.
    addRuntime(problem) {
      pendingRuntime.push(problem);
      if (pendingRuntime.length > 2000) pendingRuntime.splice(0, pendingRuntime.length - 2000);
      if (!runtimeTimer) runtimeTimer = setTimeout(() => {
        runtimeTimer = null;
        const current = store.all().filter(p => p.origin === "runtime");
        store.set("runtime", current.concat(pendingRuntime.splice(0)));
      }, 150);
    },
    clearRuntime() { pendingRuntime.length = 0; store.clear("runtime"); },
    setBuild(list) { store.set("build", list); },
    check: scheduleCheck
  };

  ACode.tools.register("problems", {
    side: "bottom", icon: "report", order: 40,
    title: () => hyadeOSI18n.t("acode.tool.problems", "Problems"),
    keys: { acode: "Alt+6", vscode: "Ctrl+Shift+M" },
    mount({ content, tabs }) {
      host = el("div.tool-pane");
      content.append(host);
      const pick = id => { filter = id; ACode.tools.tabs(tabs, items(), filter, pick); render(); };
      const items = () => [
        { id: "all", label: hyadeOSI18n.t("acode.problems.all", "Project") },
        { id: "current", label: hyadeOSI18n.t("acode.problems.current", "Current file") },
        { id: "errors", label: hyadeOSI18n.t("acode.problems.errors", "Errors only") }];
      pick("all");
    }
  });

  ACode.on("monaco-ready", monaco => monaco.editor.onDidChangeMarkers(() => { clearTimeout(ACode.Problems._m); ACode.Problems._m = setTimeout(fromMonaco, 120); }));
  ACode.on("project", () => { for (const source of ["monaco", "check", "runtime", "build", "git"]) store.clear(source); Object.keys(ACode.project.files).forEach(scanConflicts); scheduleCheck(); });
  ACode.on("saved", scheduleCheck);
  ACode.on("files-changed", scheduleCheck);
  ACode.on("active", () => { if (filter === "current") render(); });
  ACode.on("monaco-ready", () => ACode.Editor.onDidChangeContent(rel => { clearTimeout(ACode.Problems._c); ACode.Problems._c = setTimeout(() => scanConflicts(rel), 300); }));
  store.subscribe(() => { render(); clearTimeout(ACode.Problems._d); ACode.Problems._d = setTimeout(toMonaco, 50); });
  document.addEventListener("DOMContentLoaded", () => document.getElementById("sb-problems").addEventListener("click", () => ACode.tools.toggle("problems")));
})();
