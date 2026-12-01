// Getting around: Search Everywhere (double Shift: files, symbols, actions), Go to File,
// Recent Files, Recent Locations, and Find in Files with replace.
(function () {
  "use strict";
  const { el, icon } = ACode;
  const S = ACodeSearchModel;
  let recentFiles = [], recentLocations = [];

  // ---------------------------------------------------------------- the palette
  function highlight(label, query) {
    const node = el("span.main");
    const q = String(query || "").toLowerCase().replace(/\s+/g, "");
    let at = 0;
    for (const ch of label) {
      if (at < q.length && ch.toLowerCase() === q[at]) { node.append(el("mark", {}, ch)); at++; }
      else node.append(ch);
    }
    return node;
  }
  function palette({ tabs, tab, placeholder, source }) {
    let current = tab, items = [], index = 0, seq = 0;
    const input = el("input", { placeholder, spellcheck: "false", "aria-label": placeholder });
    const list = el("div.palette-list", { role: "listbox" });
    const tabRow = tabs ? el("div.palette-tabs") : null;
    const scrim = el("div.scrim.top");
    const box = el("div.palette", { role: "dialog" }, tabRow, el("div.palette-input", {}, icon("search"), input), list,
      el("div.palette-foot", {}, el("span", {}, "↑↓ ", hyadeOSI18n.t("acode.palette.move", "move")), el("span", {}, "↵ ", hyadeOSI18n.t("acode.palette.open", "open")), tabs ? el("span", {}, "Tab ", hyadeOSI18n.t("acode.palette.next-tab", "next tab")) : null, el("span", {}, "Esc ", hyadeOSI18n.t("acode.palette.close", "close"))));
    scrim.append(box);
    const close = () => { scrim.remove(); ACode.Editor.focus(); };
    const drawTabs = () => {
      if (!tabRow) return;
      tabRow.innerHTML = "";
      tabs.forEach(t => tabRow.append(el("button.tool-tab" + (t.id === current ? ".on" : ""), { onclick: () => { current = t.id; drawTabs(); update(); input.focus(); } }, t.label)));
    };
    const draw = () => {
      list.innerHTML = "";
      if (!items.length) { list.append(el("div.tool-empty", { style: { height: "60px" } }, hyadeOSI18n.t("acode.palette.nothing", "Nothing found"))); return; }
      items.forEach((item, i) => {
        const row = el("div.palette-item" + (i === index ? ".active" : ""), { role: "option", onmousemove: () => { if (index !== i) { index = i; draw(); } }, onclick: () => pick(i) },
          item.iconNode || icon(item.icon || "draft"), highlight(item.label, input.value), el("span.detail", {}, item.detail || ""), item.kbd ? el("span.kbd", {}, item.kbd) : null);
        list.append(row);
        if (i === index) requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" }));
      });
    };
    const update = async () => {
      const mine = ++seq;
      const result = await source(input.value, current);
      if (mine !== seq) return;
      items = result.slice(0, 60);
      index = 0;
      draw();
    };
    const pick = i => { const item = items[i]; if (!item) return; close(); setTimeout(() => item.run(), 0); };
    input.addEventListener("input", update);
    input.addEventListener("keydown", event => {
      if (event.key === "ArrowDown") { index = Math.min(items.length - 1, index + 1); draw(); event.preventDefault(); }
      else if (event.key === "ArrowUp") { index = Math.max(0, index - 1); draw(); event.preventDefault(); }
      else if (event.key === "Enter") { pick(index); event.preventDefault(); }
      else if (event.key === "Escape") { close(); event.preventDefault(); }
      else if (event.key === "Tab" && tabs) { const i = tabs.findIndex(t => t.id === current); current = tabs[(i + (event.shiftKey ? tabs.length - 1 : 1)) % tabs.length].id; drawTabs(); update(); event.preventDefault(); }
    });
    scrim.addEventListener("mousedown", event => { if (event.target === scrim) close(); });
    document.body.append(scrim);
    drawTabs();
    update();
    input.focus();
  }

  // ---------------------------------------------------------------- sources
  function fileItems() {
    const project = ACode.project;
    return [...Object.keys(project.files), ...project.binary].map(rel => ({
      label: rel.split("/").pop(), detail: rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "", iconNode: ACode.fileIcon(rel), kind: "file", rel,
      run: () => ACode.Editor.open(rel)
    }));
  }
  function actionItems() {
    return ACode.actions.all().filter(a => a.title && (!a.enabled || a.enabled())).map(a => ({
      label: typeof a.title === "function" ? a.title() : a.title, icon: a.icon || "bolt", kbd: ACode.actions.label(a.id), kind: "action",
      detail: hyadeOSI18n.t("acode.palette.action", "Action"), run: () => ACode.actions.run(a.id)
    }));
  }
  async function symbolItems() {
    const project = ACode.project, monaco = ACode.monaco, items = [];
    let getWorker = null;
    try { getWorker = await monaco.languages.typescript.getJavaScriptWorker(); } catch (error) {}
    for (const rel of Object.keys(project.files)) {
      const model = ACode.Editor.model(rel);
      if (!model) continue;
      const text = model.getValue();
      const add = (name, kindIcon, offset) => {
        const pos = model.getPositionAt(offset);
        items.push({ label: name, icon: kindIcon, detail: `${rel}:${pos.lineNumber}`, kind: "symbol", run: () => ACode.Editor.open(rel, { line: pos.lineNumber, col: pos.column }) });
      };
      if (/\.(m?js|cjs)$/i.test(rel) && getWorker) {
        try {
          const worker = await getWorker(model.uri);
          const tree = await worker.getNavigationTree(model.uri.toString());
          const walk = (node, depth) => {
            if (depth > 0 && node.text && node.spans && node.spans[0] && !["<function>", "<class>"].includes(node.text)) {
              const glyph = { function: "function", method: "function", class: "category", const: "variable_insert", let: "variable_insert", var: "variable_insert", property: "label" }[node.kind] || "tag";
              if (["function", "method", "class", "const", "let", "var"].includes(node.kind) && depth <= 3) add(node.text, glyph, node.spans[0].start);
            }
            (node.childItems || []).forEach(child => walk(child, depth + 1));
          };
          walk(tree, 0);
        } catch (error) {}
      } else if (/\.css$/i.test(rel)) {
        for (const m of text.matchAll(/(^|})\s*([^{}@/][^{}]*?)\s*\{/g)) add(m[2].trim().slice(0, 80), "style", m.index + m[0].indexOf(m[2]));
      } else if (/\.html?$/i.test(rel)) {
        for (const m of text.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)) add("#" + m[1], "tag", m.index + 1);
      }
    }
    return items;
  }
  function recentItems(query) {
    const list = recentFiles.filter(rel => rel in ACode.project.files || ACode.project.binary.includes(rel));
    const items = list.map(rel => ({ label: rel.split("/").pop(), detail: rel, iconNode: ACode.fileIcon(rel), run: () => ACode.Editor.open(rel) }));
    return query ? S.rank(query, items) : items;
  }

  function searchEverywhere(tab) {
    if (!ACode.project) return;
    let symbols = null;
    palette({
      tab: tab || "all",
      placeholder: hyadeOSI18n.t("acode.palette.placeholder", "Search files, symbols and actions"),
      tabs: [
        { id: "all", label: hyadeOSI18n.t("acode.palette.all", "All") },
        { id: "files", label: hyadeOSI18n.t("acode.palette.files", "Files") },
        { id: "symbols", label: hyadeOSI18n.t("acode.palette.symbols", "Symbols") },
        { id: "actions", label: hyadeOSI18n.t("acode.palette.actions", "Actions") }],
      source: async (query, current) => {
        if (current === "files") return query ? S.rank(query, fileItems()) : recentItems("").concat(fileItems().filter(f => !recentFiles.includes(f.rel))).slice(0, 50);
        if (current === "actions") return S.rank(query, actionItems());
        if (!symbols && (current === "symbols" || query)) symbols = await symbolItems();
        if (current === "symbols") return S.rank(query, symbols || []);
        if (!query) return recentItems("").slice(0, 8).concat(actionItems().slice(0, 0));
        const files = S.rank(query, fileItems(), 12), syms = S.rank(query, symbols || [], 12), acts = S.rank(query, actionItems(), 10);
        return [...files, ...syms, ...acts];
      }
    });
  }
  function recentFilesPopup() {
    palette({ placeholder: hyadeOSI18n.t("acode.palette.recent", "Recent files"), source: query => recentItems(query) });
  }
  function recentLocationsPopup() {
    palette({
      placeholder: hyadeOSI18n.t("acode.palette.recent-locations", "Recent locations"),
      source: query => {
        const items = recentLocations.filter(l => l.rel in ACode.project.files).map(l => {
          const model = ACode.Editor.model(l.rel);
          const text = model && l.line <= model.getLineCount() ? model.getLineContent(l.line).trim().slice(0, 80) : "";
          return { label: text || `${l.rel}:${l.line}`, detail: `${l.rel}:${l.line}`, iconNode: ACode.fileIcon(l.rel), run: () => ACode.Editor.open(l.rel, { line: l.line, col: l.col }) };
        });
        return query ? S.rank(query, items) : items;
      }
    });
  }

  // ---------------------------------------------------------------- find in files
  let findState = { query: "", replace: "", regex: false, caseSensitive: false, wholeWord: false, results: [] };
  let findHost = null;
  function currentTexts() {
    const files = {};
    for (const rel of Object.keys(ACode.project.files)) { const m = ACode.Editor.model(rel); files[rel] = m ? m.getValue() : ACode.project.files[rel]; }
    return files;
  }
  async function findDialog(withReplace) {
    const selection = ACode.editor && ACode.editor.getModel() ? ACode.editor.getModel().getValueInRange(ACode.editor.getSelection()) : "";
    if (selection && !selection.includes("\n")) findState.query = selection;
    const result = await ACode.dialog({
      title: withReplace ? hyadeOSI18n.t("acode.find.replace-title", "Replace in Files") : hyadeOSI18n.t("acode.find.title", "Find in Files"),
      top: true,
      body: close => {
        const query = el("input.field", { value: findState.query, autofocus: true, spellcheck: "false", placeholder: hyadeOSI18n.t("acode.find.query", "Text to find") });
        const toggle = (key, label, title) => { const b = el("button.toggle-chip" + (findState[key] ? ".on" : ""), { title, onclick: () => { findState[key] = !findState[key]; b.classList.toggle("on", findState[key]); } }, label); return b; };
        const replace = withReplace ? el("input.field", { value: findState.replace, spellcheck: "false", placeholder: hyadeOSI18n.t("acode.find.replace-with", "Replace with") }) : null;
        const submit = () => close({ query: query.value, replace: replace ? replace.value : null });
        [query, replace].forEach(input => input && input.addEventListener("keydown", event => { if (event.key === "Enter") submit(); }));
        ACode._find = submit;
        return el("div.dialog-body", {},
          el("div.find-row", {}, query, toggle("caseSensitive", "Aa", hyadeOSI18n.t("acode.find.case", "Match case")), toggle("wholeWord", "W", hyadeOSI18n.t("acode.find.word", "Whole words")), toggle("regex", ".*", hyadeOSI18n.t("acode.find.regex", "Regular expression"))),
          replace ? el("div.find-row", {}, replace) : null);
      },
      buttons: [{ label: hyadeOSI18n.t("acode.common.cancel", "Cancel"), value: null }, { label: withReplace ? hyadeOSI18n.t("acode.find.preview", "Find and preview") : hyadeOSI18n.t("acode.find.find", "Find"), primary: true, onClick: () => ACode._find() }]
    });
    if (!result || !result.query) return;
    findState.query = result.query;
    findState.replace = result.replace;
    findState.results = S.findInFiles(currentTexts(), findState);
    ACode.tools.show("find");
    renderFind();
  }
  function renderFind() {
    if (!findHost) return;
    findHost.innerHTML = "";
    if (!findState.query) { findHost.append(el("div.tool-empty", {}, icon("search"), hyadeOSI18n.t("acode.find.hint", "Find in Files searches every file of the project."), el("span.kbd", {}, ACode.actions.label("find.files")))); return; }
    const results = findState.results;
    const head = el("div", { style: { display: "flex", alignItems: "center", gap: "10px", padding: "6px 12px", fontSize: "12px", color: "var(--text-2)" } },
      el("span", {}, hyadeOSI18n.t("acode.find.count", "{n} result(s) for “{query}”", { n: results.length, query: findState.query })));
    if (findState.replace != null && results.length) {
      head.append(el("span", { style: { flex: 1 } }), el("button.btn.primary", { style: { height: "26px" }, onclick: replaceAll }, icon("find_replace"), hyadeOSI18n.t("acode.find.replace-all", "Replace all with “{text}”", { text: findState.replace })));
    }
    findHost.append(head);
    const groups = {};
    for (const r of results) (groups[r.file] = groups[r.file] || []).push(r);
    const list = el("div.list");
    for (const [file, hits] of Object.entries(groups)) {
      list.append(el("div.list-group", {}, ACode.fileIcon(file), el("span", {}, file), el("span.count", {}, String(hits.length))));
      for (const hit of hits) {
        const before = hit.preview.slice(Math.max(0, hit.col - 1 - 40), hit.col - 1), match = hit.preview.substr(hit.col - 1, hit.length), after = hit.preview.slice(hit.col - 1 + hit.length, hit.col - 1 + hit.length + 80);
        list.append(el("div.list-item", { onclick: () => ACode.Editor.open(file, { line: hit.line, col: hit.col }) },
          el("span.find-hit", { style: { flex: 1, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" } }, before.trimStart(), el("mark", {}, match), after), el("span.where", {}, String(hit.line))));
      }
    }
    findHost.append(list);
  }
  async function replaceAll() {
    const files = [...new Set(findState.results.map(r => r.file))];
    const ok = await ACode.confirm(hyadeOSI18n.t("acode.find.confirm-title", "Replace everywhere?"),
      hyadeOSI18n.t("acode.find.confirm-text", "{n} match(es) in {files} file(s) become “{text}”. You can undo each file with Ctrl+Z.", { n: findState.results.length, files: files.length, text: findState.replace }),
      hyadeOSI18n.t("acode.find.replace", "Replace"));
    if (!ok) return;
    for (const rel of files) {
      const model = ACode.Editor.ensureModel(rel, ACode.project.files[rel]);
      const next = S.replacePreview(model.getValue(), findState, findState.replace);
      if (next !== model.getValue()) model.pushEditOperations([], [{ range: model.getFullModelRange(), text: next }], () => null);
    }
    await ACode.Editor.saveAll();
    findState.results = S.findInFiles(currentTexts(), findState);
    renderFind();
    ACode.toast("ok", hyadeOSI18n.t("acode.find.replaced", "Replaced in {files} file(s)", { files: files.length }));
  }

  ACode.tools.register("find", {
    side: "bottom", icon: "manage_search", order: 60,
    title: () => hyadeOSI18n.t("acode.tool.find", "Find"),
    keys: { acode: "Alt+3", vscode: "Ctrl+Shift+H" },
    mount({ content, actions }) {
      findHost = el("div.tool-pane");
      content.append(findHost);
      actions.append(el("button.icon-btn", { title: hyadeOSI18n.t("acode.find.again", "Search again"), onclick: () => { findState.results = S.findInFiles(currentTexts(), findState); renderFind(); } }, icon("refresh")));
      renderFind();
    }
  });

  const A = ACode.actions;
  A.register("search.everywhere", { title: () => hyadeOSI18n.t("acode.empty.search", "Search Everywhere"), icon: "search", keys: { acode: [], vscode: "Ctrl+Shift+P" }, run: () => searchEverywhere("all") });
  A.register("search.files", { title: () => hyadeOSI18n.t("acode.empty.goto-file", "Go to File"), icon: "description", keys: { acode: "Ctrl+Shift+N", vscode: "Ctrl+P" }, run: () => searchEverywhere("files") });
  A.register("search.actions", { title: () => hyadeOSI18n.t("acode.palette.find-action", "Find Action"), icon: "bolt", keys: { acode: "Ctrl+Shift+A", vscode: "Ctrl+Shift+A" }, run: () => searchEverywhere("actions") });
  A.register("search.symbols", { title: () => hyadeOSI18n.t("acode.palette.goto-symbol", "Go to Symbol"), icon: "function", keys: { acode: "Ctrl+Alt+Shift+N", vscode: "Ctrl+T" }, run: () => searchEverywhere("symbols") });
  A.register("search.recent", { title: () => hyadeOSI18n.t("acode.empty.recent", "Recent Files"), icon: "history", keys: { acode: "Ctrl+E", vscode: "Ctrl+R" }, run: recentFilesPopup });
  A.register("search.locations", { title: () => hyadeOSI18n.t("acode.palette.recent-locations", "Recent locations"), icon: "pin_drop", keys: { acode: "Ctrl+Shift+E", vscode: "Ctrl+Shift+R" }, run: recentLocationsPopup });
  A.register("find.files", { title: () => hyadeOSI18n.t("acode.find.title", "Find in Files"), icon: "manage_search", keys: { acode: "Ctrl+Shift+F", vscode: "Ctrl+Shift+F" }, run: () => findDialog(false) });
  A.register("find.replace", { title: () => hyadeOSI18n.t("acode.find.replace-title", "Replace in Files"), icon: "find_replace", keys: { acode: "Ctrl+Shift+R", vscode: "Ctrl+Shift+J" }, run: () => findDialog(true) });

  document.getElementById("tb-search").addEventListener("click", () => searchEverywhere("all"));
  ACode.on("active", rel => { if (!rel) return; recentFiles = [rel, ...recentFiles.filter(r => r !== rel)].slice(0, 30); });
  ACode.on("location", loc => {
    const last = recentLocations[0];
    if (last && last.rel === loc.rel && Math.abs(last.line - loc.line) < 8) { recentLocations[0] = loc; return; }
    recentLocations = [loc, ...recentLocations.filter(l => !(l.rel === loc.rel && l.line === loc.line))].slice(0, 30);
  });
  ACode.on("project", () => { recentFiles = []; recentLocations = []; findState = { ...findState, query: "", results: [] }; renderFind(); });
  ACode.on("file-renamed", ({ from, to }) => { recentFiles = recentFiles.map(r => r === from ? to : r.startsWith(from + "/") ? to + r.slice(from.length) : r); });
})();
