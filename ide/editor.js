// The editor: Monaco (hyadeOS's own copy, desktop/assets/vendor/monaco), one model per text
// file of the project so errors are known for every file, tabs, saving, diffs and the
// decorations other parts of the IDE draw (breakpoints, the paused line, problems).
(function () {
  "use strict";
  const { el, icon } = ACode;
  const MONACO = "/desktop/assets/vendor/monaco";
  const tabs = [];            // [{ rel, viewState }]
  let active = null;          // rel of the shown tab
  const saved = new Map();    // rel -> alternative version id at last save
  const decorations = new Map(); // rel -> Map(key -> ids)
  const changeListeners = new Set();
  const gutterListeners = new Set();
  let editor = null, diffEditor = null, saveTimer = null, suppress = false;

  // ---------------------------------------------------------------- Monaco
  function loadMonaco() {
    return new Promise((resolve, reject) => {
      if (window.monaco) return resolve(window.monaco);
      window.MonacoEnvironment = {
        getWorkerUrl: () => `data:text/javascript;charset=utf-8,${encodeURIComponent(
          `self.MonacoEnvironment = { baseUrl: '${location.origin}${MONACO}/' };importScripts('${location.origin}${MONACO}/vs/base/worker/workerMain.js');`)}`
      };
      const loader = document.createElement("script");
      loader.src = `${MONACO}/vs/loader.js`;
      loader.onerror = () => reject(new Error("Monaco could not be loaded"));
      loader.onload = () => {
        const nls = hyadeOSI18n.language && hyadeOSI18n.language !== "en" ? { "vs/nls": { availableLanguages: { "*": hyadeOSI18n.language } } } : {};
        window.require.config({ paths: { vs: `${MONACO}/vs` }, ...nls });
        window.require(["vs/editor/editor.main"], () => resolve(window.monaco), reject);
      };
      document.head.append(loader);
    });
  }

  function defineTheme(monaco) {
    monaco.editor.defineTheme("acode-dark", {
      base: "vs-dark", inherit: true,
      rules: [
        { token: "comment", foreground: "6c7487", fontStyle: "italic" },
        { token: "keyword", foreground: "c792ff" },
        { token: "string", foreground: "9fdc8a" },
        { token: "number", foreground: "ffb86c" },
        { token: "regexp", foreground: "ff9ac1" },
        { token: "type", foreground: "6cd4ff" },
        { token: "delimiter", foreground: "a5adbf" },
        { token: "tag", foreground: "ff8a80" },
        { token: "attribute.name", foreground: "ffcf6b" },
        { token: "attribute.value", foreground: "9fdc8a" },
        { token: "identifier", foreground: "e6e9f2" }
      ],
      colors: {
        "editor.background": "#0c0f16",
        "editor.foreground": "#e6e9f2",
        "editorLineNumber.foreground": "#3d4455",
        "editorLineNumber.activeForeground": "#a5adbf",
        "editor.lineHighlightBackground": "#ffffff08",
        "editor.lineHighlightBorder": "#00000000",
        "editor.selectionBackground": ACode.settings.accent + "40",
        "editor.inactiveSelectionBackground": ACode.settings.accent + "22",
        "editorCursor.foreground": ACode.settings.accent,
        "editorIndentGuide.background": "#ffffff0c",
        "editorIndentGuide.activeBackground": "#ffffff22",
        "editorGutter.background": "#0c0f16",
        "editorWidget.background": "#161a24",
        "editorWidget.border": "#ffffff14",
        "editorSuggestWidget.background": "#161a24",
        "editorSuggestWidget.selectedBackground": ACode.settings.accent + "55",
        "editorHoverWidget.background": "#161a24",
        "editorError.foreground": "#ff5c6c",
        "editorWarning.foreground": "#ffb84d",
        "editorOverviewRuler.border": "#00000000",
        "scrollbarSlider.background": "#ffffff14",
        "scrollbarSlider.hoverBackground": "#ffffff24",
        "minimap.background": "#0c0f16",
        "diffEditor.insertedTextBackground": "#3ddc9722",
        "diffEditor.removedTextBackground": "#ff5c6c22"
      }
    });
  }

  async function init() {
    const monaco = await loadMonaco();
    defineTheme(monaco);
    const js = monaco.languages.typescript.javascriptDefaults;
    js.setCompilerOptions({ target: monaco.languages.typescript.ScriptTarget.ES2020, allowJs: true, checkJs: true, allowNonTsExtensions: true, noEmit: true, lib: ["es2020", "dom", "dom.iterable"] });
    js.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, // Type-only complaints that plain browser JS trips over all the time (a number into
    // textContent, "possibly null" on getElementById) are left out; syntax errors, unknown
    // names and misspelt properties stay.
    diagnosticCodesToIgnore: [2307, 7016, 80001, 80002, 80005, 2322, 2345, 2531, 2532, 2769, 18047, 18048] });
    js.setEagerModelSync(true);
    editor = monaco.editor.create(document.getElementById("editor-host"), {
      model: null, theme: "acode-dark", automaticLayout: true, glyphMargin: true, scrollBeyondLastLine: false,
      padding: { top: 10 }, smoothScrolling: true, cursorSmoothCaretAnimation: "on", cursorBlinking: "smooth",
      renderLineHighlight: "all", fixedOverflowWidgets: true, bracketPairColorization: { enabled: true },
      guides: { bracketPairs: "active" }, stickyScroll: { enabled: true }, "semanticHighlighting.enabled": true,
      ...ACodeSettingsModel.toMonacoOptions(ACode.settings)
    });
    ACode.editor = editor;
    ACode.monaco = monaco;
    editor.onDidChangeCursorPosition(event => {
      document.getElementById("sb-pos").textContent = `${event.position.lineNumber}:${event.position.column}`;
    });
    editor.onDidChangeCursorSelection(() => {
      if (!active) return;
      const pos = editor.getPosition();
      ACode.emit("location", { rel: active, line: pos.lineNumber, col: pos.column });
    });
    editor.onMouseDown(event => {
      const target = event.target;
      if (target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS && event.event.altKey) {
        gutterListeners.forEach(fn => fn(active, target.position.lineNumber, event));
      }
    });
    let hoverIds = [];
    editor.onMouseMove(event => {
      const line = event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ? event.target.position.lineNumber : null;
      hoverIds = editor.deltaDecorations(hoverIds, line ? [{ range: new monaco.Range(line, 1, line, 1), options: { glyphMarginClassName: "acode-bp-hover" } }] : []);
    });
    editor.onMouseLeave(() => { hoverIds = editor.deltaDecorations(hoverIds, []); });
    // Ctrl+S always saves, whatever the keymap.
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveAll());
    ACode.on("settings", () => {
      editor.updateOptions(ACodeSettingsModel.toMonacoOptions(ACode.settings));
      defineTheme(monaco);
      monaco.editor.setTheme("acode-dark");
      for (const model of monaco.editor.getModels()) model.updateOptions({ tabSize: ACode.settings.tabSize });
      updateStatus();
    });
    renderEmpty();
    return monaco;
  }

  // ---------------------------------------------------------------- models
  const uri = rel => ACode.monaco.Uri.from({ scheme: "file", path: "/" + rel });
  const relOf = model => model && model.uri.scheme === "file" && !model.uri.path.startsWith("/__diff__/") ? decodeURIComponent(model.uri.path.slice(1)) : null;
  const model = rel => ACode.monaco && ACode.monaco.editor.getModel(uri(rel));
  function ensureModel(rel, text) {
    let m = model(rel);
    if (m) return m;
    m = ACode.monaco.editor.createModel(text == null ? "" : text, ACode.language(rel), uri(rel));
    m.updateOptions({ tabSize: ACode.settings.tabSize });
    saved.set(rel, m.getAlternativeVersionId());
    m.onDidChangeContent(event => {
      if (suppress) return;
      changeListeners.forEach(fn => fn(rel, event));
      renderTabs();
      scheduleSave();
    });
    return m;
  }
  const isDirty = rel => { const m = model(rel); return !!m && saved.get(rel) !== m.getAlternativeVersionId(); };
  const dirty = () => (ACode.monaco ? ACode.monaco.editor.getModels() : []).map(relOf).filter(rel => rel && isDirty(rel));

  function openProject(project) {
    for (const m of ACode.monaco.editor.getModels()) m.dispose();
    tabs.length = 0; active = null; saved.clear(); decorations.clear();
    const entries = Object.entries(project.files).slice(0, 400);
    for (const [rel, text] of entries) ensureModel(rel, text);
    const remembered = ACode.storage.get(`acode.tabs.${project.name}`, null);
    const restore = remembered && Array.isArray(remembered.tabs) ? remembered.tabs.filter(rel => rel in project.files || project.binary.includes(rel)) : [];
    for (const rel of restore) tabs.push({ rel, viewState: null });
    const first = remembered && restore.includes(remembered.active) ? remembered.active : restore[0] || ("index.html" in project.files ? "index.html" : null);
    if (first) open(first); else { renderTabs(); show(null); }
  }
  function rememberTabs() {
    if (ACode.project) ACode.storage.set(`acode.tabs.${ACode.project.name}`, { tabs: tabs.map(t => t.rel), active });
  }

  // ---------------------------------------------------------------- tabs
  function open(rel, where) {
    if (!rel) return;
    const project = ACode.project;
    const isText = rel in project.files;
    if (!isText && !project.binary.includes(rel)) return;
    let tab = tabs.find(t => t.rel === rel);
    if (!tab) {
      tab = { rel, viewState: null };
      const at = tabs.findIndex(t => t.rel === active);
      tabs.splice(at < 0 ? tabs.length : at + 1, 0, tab);
    }
    if (active && active !== rel && editor.getModel()) {
      const current = tabs.find(t => t.rel === active);
      if (current) current.viewState = editor.saveViewState();
    }
    active = rel;
    show(rel);
    if (isText && where && where.line) reveal(rel, where.line, where.col || 1, where.flash !== false);
    renderTabs();
    rememberTabs();
    ACode.emit("active", rel);
    if (!where || where.focus !== false) editor.focus();
  }
  function show(rel) {
    const project = ACode.project;
    hideDiff();
    const binary = document.getElementById("binary-host");
    const empty = document.getElementById("editor-empty");
    const host = document.getElementById("editor-host");
    empty.classList.toggle("hidden", !!rel);
    binary.classList.add("hidden");
    host.classList.toggle("hidden", !rel);
    if (!rel) { editor.setModel(null); renderBreadcrumb(); updateStatus(); return; }
    if (project.binary.includes(rel)) {
      host.classList.add("hidden");
      binary.classList.remove("hidden");
      binary.innerHTML = "";
      const [dir, name] = rel.includes("/") ? [rel.slice(0, rel.lastIndexOf("/")), rel.slice(rel.lastIndexOf("/") + 1)] : ["", rel];
      const src = `/api/system/files/raw?path=${encodeURIComponent(dir ? `${project.root}/${dir}` : project.root)}&name=${encodeURIComponent(name)}`;
      binary.append(/\.(png|jpe?g|gif|webp|ico|bmp|avif|svg)$/i.test(rel)
        ? el("img", { src, alt: rel })
        : el("div.empty", {}, icon("draft"), el("b", {}, rel), el("span", {}, hyadeOSI18n.t("acode.editor.binary", "This is a binary file, so ACode doesn't open it as text."))));
      editor.setModel(null);
    } else {
      const m = ensureModel(rel, project.files[rel]);
      editor.setModel(m);
      const tab = tabs.find(t => t.rel === rel);
      if (tab && tab.viewState) editor.restoreViewState(tab.viewState);
    }
    renderBreadcrumb();
    updateStatus();
  }
  function reveal(rel, line, col = 1, flash = true) {
    if (active !== rel) return open(rel, { line, col, flash });
    const m = model(rel);
    if (!m) return;
    line = Math.max(1, Math.min(line, m.getLineCount()));
    editor.setPosition({ lineNumber: line, column: col });
    editor.revealLineInCenterIfOutsideViewport(line, 0);
    if (flash) {
      const ids = editor.deltaDecorations([], [{ range: new ACode.monaco.Range(line, 1, line, 1), options: { isWholeLine: true, className: "acode-flash-line" } }]);
      setTimeout(() => editor.deltaDecorations(ids, []), 1300);
    }
    editor.focus();
  }
  async function close(rel) {
    const index = tabs.findIndex(t => t.rel === rel);
    if (index < 0) return;
    if (isDirty(rel)) await save(rel);
    tabs.splice(index, 1);
    if (active === rel) {
      const next = tabs[index] || tabs[index - 1];
      active = null;
      if (next) open(next.rel); else show(null);
    }
    renderTabs();
    rememberTabs();
  }
  async function closeOthers(rel) { for (const t of [...tabs]) if (t.rel !== rel) await close(t.rel); }
  async function closeAll() { for (const t of [...tabs]) await close(t.rel); }

  function renderTabs() {
    const host = document.getElementById("tabs");
    if (!host) return;
    const problems = ACode.problems.byFile();
    host.innerHTML = "";
    for (const tab of tabs) {
      const name = tab.rel.split("/").pop();
      const dupe = tabs.some(other => other !== tab && other.rel.split("/").pop() === name);
      const node = el("div.tab" + (tab.rel === active ? ".on" : "") + (isDirty(tab.rel) ? ".dirty" : "") + ((problems[tab.rel] || []).some(p => p.severity === "error") ? ".has-error" : ""), {
        role: "tab", title: tab.rel, draggable: "true",
        onclick: () => open(tab.rel),
        onauxclick: event => { if (event.button === 1) close(tab.rel); },
        oncontextmenu: event => {
          event.preventDefault();
          ACode.menu({ x: event.clientX, y: event.clientY }, [
            { icon: "close", label: hyadeOSI18n.t("acode.tabs.close", "Close"), kbd: ACode.actions.label("editor.close"), action: () => close(tab.rel) },
            { icon: "tab_close", label: hyadeOSI18n.t("acode.tabs.close-others", "Close other tabs"), action: () => closeOthers(tab.rel) },
            { icon: "clear_all", label: hyadeOSI18n.t("acode.tabs.close-all", "Close all tabs"), action: closeAll },
            "-",
            { icon: "account_tree", label: hyadeOSI18n.t("acode.tabs.reveal", "Show in Project"), action: () => ACode.emit("reveal-in-tree", tab.rel) },
            { icon: "content_copy", label: hyadeOSI18n.t("acode.tabs.copy-path", "Copy path"), action: () => navigator.clipboard.writeText(tab.rel).catch(() => {}) }
          ]);
        }
      }, ACode.fileIcon(name), el("span.name", {}, name), dupe ? el("span", { style: { color: "var(--text-3)", fontSize: "11px" } }, tab.rel.split("/").slice(-2, -1)[0] || "") : null,
        el("button.close", { "aria-label": hyadeOSI18n.t("acode.tabs.close", "Close"), onclick: event => { event.stopPropagation(); close(tab.rel); } }, icon("close")));
      node.addEventListener("dragstart", event => event.dataTransfer.setData("text/acode-tab", tab.rel));
      node.addEventListener("dragover", event => { event.preventDefault(); node.classList.add("drag-over"); });
      node.addEventListener("dragleave", () => node.classList.remove("drag-over"));
      node.addEventListener("drop", event => {
        event.preventDefault();
        node.classList.remove("drag-over");
        const from = tabs.findIndex(t => t.rel === event.dataTransfer.getData("text/acode-tab"));
        const to = tabs.indexOf(tab);
        if (from < 0 || from === to) return;
        tabs.splice(to, 0, tabs.splice(from, 1)[0]);
        renderTabs(); rememberTabs();
      });
      host.append(node);
      if (tab.rel === active) requestAnimationFrame(() => node.scrollIntoView({ block: "nearest", inline: "nearest" }));
    }
  }
  function renderBreadcrumb() {
    const host = document.getElementById("breadcrumb");
    host.innerHTML = "";
    if (!ACode.project) return;
    const parts = [ACode.project.name, ...(active ? active.split("/") : [])];
    parts.forEach((part, i) => {
      if (i) host.append(icon("chevron_right", "sep"));
      host.append(el("span" + (i === parts.length - 1 ? ".last" : ""), {}, part));
    });
  }
  function renderEmpty() {
    const host = document.getElementById("editor-empty");
    host.innerHTML = "";
    const row = (label, id) => el("div.row", {}, el("span", {}, label), el("span.kbd", {}, ACode.actions.label(id) || "—"));
    host.append(
      row(hyadeOSI18n.t("acode.empty.search", "Search Everywhere"), "search.everywhere"),
      row(hyadeOSI18n.t("acode.empty.goto-file", "Go to File"), "search.files"),
      row(hyadeOSI18n.t("acode.empty.recent", "Recent Files"), "search.recent"),
      row(hyadeOSI18n.t("acode.empty.run", "Run"), "run.run"),
      row(hyadeOSI18n.t("acode.empty.project", "Project"), "tool.project"));
    host.firstChild.lastChild.textContent = ACode.settings.keymap === "acode" ? "Shift Shift" : ACode.actions.label("search.everywhere");
  }
  function updateStatus() {
    const m = editor && editor.getModel();
    document.getElementById("sb-lang").textContent = m ? ACode.languageName(m.getLanguageId()) : "";
    document.getElementById("sb-indent").textContent = m ? hyadeOSI18n.t("acode.status.spaces", "{n} spaces", { n: ACode.settings.tabSize }) : "";
    document.getElementById("sb-eol").textContent = m ? (m.getEOL() === "\r\n" ? "CRLF" : "LF") : "";
    document.getElementById("sb-enc").textContent = m ? "UTF-8" : "";
    document.getElementById("sb-pos").textContent = m && editor.getPosition() ? `${editor.getPosition().lineNumber}:${editor.getPosition().column}` : "";
  }

  // ---------------------------------------------------------------- saving
  function scheduleSave() {
    if (!ACode.settings.autoSave) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveAll().catch(error => ACode.fail(error, hyadeOSI18n.t("acode.editor.save-failed", "Couldn't save"))), 800);
  }
  async function save(rel) {
    const m = model(rel);
    if (!m || !isDirty(rel)) return false;
    const version = m.getAlternativeVersionId();
    const text = m.getValue();
    await ACode.P.saveFile(ACode.project, rel, text);
    saved.set(rel, version);
    renderTabs();
    ACode.emit("saved", rel);
    return true;
  }
  async function saveAll() {
    clearTimeout(saveTimer);
    let count = 0;
    for (const rel of dirty()) if (await save(rel)) count++;
    return count;
  }

  // ---------------------------------------------------------------- file changes from elsewhere
  function fileCreated(rel, text) { ensureModel(rel, text); }
  function fileRenamed(from, to) {
    const moves = tabs.filter(t => t.rel === from || t.rel.startsWith(from + "/"));
    for (const m of ACode.monaco.editor.getModels()) {
      const rel = relOf(m);
      if (!rel || (rel !== from && !rel.startsWith(from + "/"))) continue;
      const next = to + rel.slice(from.length);
      const text = m.getValue();
      const wasDirty = isDirty(rel);
      m.dispose();
      const created = ensureModel(next, text);
      if (!wasDirty) saved.set(next, created.getAlternativeVersionId());
    }
    for (const tab of moves) tab.rel = to + tab.rel.slice(from.length);
    if (active && (active === from || active.startsWith(from + "/"))) { active = to + active.slice(from.length); show(active); }
    renderTabs(); rememberTabs();
  }
  function fileDeleted(rel) {
    for (const m of ACode.monaco.editor.getModels()) {
      const r = relOf(m);
      if (r && (r === rel || r.startsWith(rel + "/"))) m.dispose();
    }
    const gone = tabs.filter(t => t.rel === rel || t.rel.startsWith(rel + "/"));
    for (const tab of gone) tabs.splice(tabs.indexOf(tab), 1);
    if (active && gone.some(t => t.rel === active)) { active = null; if (tabs[0]) open(tabs[0].rel); else show(null); }
    renderTabs(); rememberTabs();
  }
  // After a git checkout/pull or a change in the Terminal: files that weren't edited here
  // take the content on disk; edited ones keep their edits.
  function syncFromDisk(project) {
    const now = new Set(Object.keys(project.files));
    for (const m of ACode.monaco.editor.getModels()) {
      const rel = relOf(m);
      if (!rel) continue;
      if (!now.has(rel)) { if (!isDirty(rel)) fileDeleted(rel); continue; }
      if (!isDirty(rel) && m.getValue() !== project.files[rel]) {
        suppress = true;
        m.pushEditOperations([], [{ range: m.getFullModelRange(), text: project.files[rel] }], () => null);
        suppress = false;
        saved.set(rel, m.getAlternativeVersionId());
        changeListeners.forEach(fn => fn(rel, { reload: true }));
      }
    }
    for (const rel of now) if (!model(rel)) ensureModel(rel, project.files[rel]);
    renderTabs();
  }

  // ---------------------------------------------------------------- diff
  function showDiff(rel, head, work, { title } = {}) {
    const host = document.getElementById("diff-host");
    const monaco = ACode.monaco;
    hideDiff();
    host.classList.remove("hidden");
    host.classList.add("with-bar");
    document.getElementById("editor-host").classList.add("hidden");
    document.getElementById("binary-host").classList.add("hidden");
    document.getElementById("editor-empty").classList.add("hidden");
    const bar = el("div.diff-bar", {}, icon("difference"), el("b", {}, rel), el("span", {}, title || hyadeOSI18n.t("acode.diff.title", "Last commit ↔ your version")),
      el("span", { style: { flex: 1 } }), el("button.btn", { style: { height: "24px" }, onclick: () => { hideDiff(); show(active); } }, hyadeOSI18n.t("acode.diff.close", "Close diff")));
    host.append(bar);
    const inner = el("div", { style: { position: "absolute", inset: "32px 0 0 0" } });
    host.append(inner);
    diffEditor = monaco.editor.createDiffEditor(inner, { theme: "acode-dark", automaticLayout: true, renderSideBySide: inner.clientWidth > 700, readOnly: false, originalEditable: false, ...ACodeSettingsModel.toMonacoOptions(ACode.settings) });
    const original = monaco.editor.createModel(head == null ? "" : head, ACode.language(rel), monaco.Uri.from({ scheme: "file", path: `/__diff__/${Date.now()}/${rel}` }));
    const modified = rel in ACode.project.files ? ensureModel(rel, work) : monaco.editor.createModel(work == null ? "" : work, ACode.language(rel), monaco.Uri.from({ scheme: "file", path: `/__diff__/w${Date.now()}/${rel}` }));
    diffEditor.setModel({ original, modified });
    diffEditor._acodeOriginal = original;
    diffEditor._acodeTemp = relOf(modified) ? null : modified;
  }
  function hideDiff() {
    const host = document.getElementById("diff-host");
    if (diffEditor) {
      const { _acodeOriginal, _acodeTemp } = diffEditor;
      diffEditor.dispose();
      _acodeOriginal && _acodeOriginal.dispose();
      _acodeTemp && _acodeTemp.dispose();
      diffEditor = null;
    }
    host.innerHTML = "";
    host.classList.add("hidden");
    document.getElementById("editor-host").classList.toggle("hidden", !active);
  }

  // ---------------------------------------------------------------- decorations
  function decorate(rel, key, list) {
    const m = model(rel);
    if (!m) return;
    if (!decorations.has(rel)) decorations.set(rel, new Map());
    const byKey = decorations.get(rel);
    byKey.set(key, m.deltaDecorations(byKey.get(key) || [], list));
  }
  function clearDecorations(key) {
    for (const [rel, byKey] of decorations) {
      const m = model(rel);
      if (m && byKey.has(key)) m.deltaDecorations(byKey.get(key), []);
      byKey.delete(key);
    }
  }

  ACode.Editor = {
    init, openProject, open, reveal, close, closeOthers, closeAll, save, saveAll, dirty, isDirty,
    model, ensureModel, relOf, uri, current: () => active, tabs: () => tabs.map(t => t.rel),
    fileCreated, fileRenamed, fileDeleted, syncFromDisk, showDiff, hideDiff, decorate, clearDecorations, renderTabs, renderEmpty,
    onDidChangeContent: fn => { changeListeners.add(fn); return () => changeListeners.delete(fn); },
    onGutterClick: fn => { gutterListeners.add(fn); return () => gutterListeners.delete(fn); },
    focus: () => editor && editor.focus()
  };
  ACode.problems.subscribe(() => renderTabs());
})();
