// Run/debug configurations (.acode/run.json) and the toolbar that uses them:
// Run, Debug, Stop, Build.
(function () {
  "use strict";
  const { el, icon } = ACode;
  let configs = [], currentName = null;
  const key = () => `acode.config.${ACode.project.name}`;

  async function load() {
    const raw = await ACode.P.readMeta(ACode.project, "run.json");
    configs = ACodeRunConfigModel.load(raw, ACode.project.files);
    const remembered = ACode.storage.get(key(), null);
    currentName = configs.some(c => c.name === remembered) ? remembered : configs[0] ? configs[0].name : null;
    renderToolbar();
  }
  const current = () => configs.find(c => c.name === currentName) || configs[0] || null;
  async function persist() {
    await ACode.P.writeMeta(ACode.project, "run.json", ACodeRunConfigModel.serialize(configs));
  }
  function renderToolbar() {
    const config = current();
    document.getElementById("tb-config-name").textContent = config ? config.name : hyadeOSI18n.t("acode.config.none", "No configuration");
    const running = ACode.Run && ACode.Run.isRunning();
    const debugging = ACode.Debugger && ACode.Debugger.isActive();
    document.getElementById("tb-stop").disabled = !(running || debugging);
    const runBtn = document.getElementById("tb-run");
    runBtn.querySelector(".running-dot")?.remove();
    if (running) runBtn.append(el("span.running-dot"));
    const debugBtn = document.getElementById("tb-debug");
    debugBtn.disabled = !ACode.caps.debug;
    debugBtn.title = ACode.caps.debug ? `${hyadeOSI18n.t("acode.toolbar.debug", "Debug")} (${ACode.actions.label("run.debug")})` : hyadeOSI18n.t("acode.debug.unavailable", "Debugging needs the hyadeOS app (it isn't available in a web browser).");
    debugBtn.querySelector(".running-dot")?.remove();
    if (debugging) debugBtn.append(el("span.running-dot", { style: { background: "#b48cff", boxShadow: "0 0 8px #b48cff" } }));
  }

  function pickMenu(anchor) {
    ACode.menu(anchor, [
      { section: hyadeOSI18n.t("acode.config.section", "Run configurations") },
      ...configs.map(config => ({ icon: config.name === currentName ? "radio_button_checked" : "web", label: config.name, action: () => { currentName = config.name; ACode.storage.set(key(), currentName); renderToolbar(); } })),
      "-",
      { icon: "edit", label: hyadeOSI18n.t("acode.config.edit", "Edit configurations…"), action: edit }
    ]);
  }

  async function edit() {
    const pages = Object.keys(ACode.project.files).filter(rel => /\.html?$/i.test(rel)).sort();
    const draft = configs.map(c => ({ ...c }));
    let selectedIndex = Math.max(0, draft.findIndex(c => c.name === currentName));
    const result = await ACode.dialog({
      title: hyadeOSI18n.t("acode.config.title", "Run/debug configurations"),
      body: close => {
        const wrap = el("div.dialog-body", { style: { flexDirection: "row", gap: "14px", minHeight: "240px" } });
        const list = el("div", { style: { width: "170px", display: "flex", flexDirection: "column", gap: "2px" } });
        const form = el("div", { style: { flex: 1, display: "flex", flexDirection: "column", gap: "12px" } });
        const draw = () => {
          list.innerHTML = "";
          draft.forEach((c, i) => list.append(el("button.rail-item" + (i === selectedIndex ? ".on" : ""), { style: { height: "30px" }, onclick: () => { selectedIndex = i; draw(); } }, icon("web"), el("span", {}, c.name))));
          list.append(el("button.rail-item", { style: { height: "30px" }, onclick: () => { draft.push({ name: uniqueName(draft, "page"), entry: pages[0] || "index.html", query: "" }); selectedIndex = draft.length - 1; draw(); } }, icon("add"), el("span", {}, hyadeOSI18n.t("acode.config.add", "Add"))));
          form.innerHTML = "";
          const c = draft[selectedIndex];
          if (!c) return;
          const name = el("input.field", { value: c.name, oninput: e => { c.name = e.target.value.trim() || c.entry; list.children[selectedIndex].lastChild.textContent = c.name; } });
          const entry = el("select.field", { onchange: e => { c.entry = e.target.value; } }, pages.map(p => el("option", { value: p, selected: p === c.entry || null }, p)));
          const query = el("input.field", { value: c.query, placeholder: "?debug=1", oninput: e => { c.query = e.target.value; } });
          form.append(
            el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.config.name", "Name")), name),
            el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.config.page", "Page to open")), entry),
            el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.config.query", "Query string")), query),
            el("button.btn.danger", { style: { alignSelf: "flex-start" }, disabled: draft.length < 2 || null, onclick: () => { draft.splice(selectedIndex, 1); selectedIndex = 0; draw(); } }, icon("delete"), hyadeOSI18n.t("acode.config.remove", "Remove")));
        };
        draw();
        wrap.append(list, form);
        return wrap;
      },
      buttons: [{ label: hyadeOSI18n.t("acode.common.cancel", "Cancel"), value: null }, { label: hyadeOSI18n.t("acode.common.save", "Save"), primary: true, value: "save" }]
    });
    if (result !== "save") return;
    configs = ACodeRunConfigModel.load(JSON.stringify(draft), ACode.project.files);
    currentName = (draft[selectedIndex] && configs.some(c => c.name === draft[selectedIndex].name)) ? draft[selectedIndex].name : configs[0] && configs[0].name;
    ACode.storage.set(key(), currentName);
    await persist();
    renderToolbar();
  }
  const uniqueName = (list, base) => { let n = list.length + 1; while (list.some(c => c.name === `${base} ${n}`)) n++; return `${base} ${n}`; };

  // Run and Build always work on what's on screen: unsaved edits are saved first.
  async function prepare() { await ACode.Editor.saveAll(); }
  function needConfig() {
    const config = current();
    if (!config) { ACode.toast("warn", hyadeOSI18n.t("acode.config.need", "Add an HTML page to run (index.html is the usual one).")); return null; }
    return config;
  }
  async function run() { const c = needConfig(); if (!c) return; await prepare(); await ACode.Run.start(c); }
  async function debug() {
    if (!ACode.caps.debug) { ACode.toast("info", hyadeOSI18n.t("acode.debug.unavailable", "Debugging needs the hyadeOS app (it isn't available in a web browser).")); return; }
    if (ACode.Debugger.isPaused()) return ACode.Debugger.resume();
    const c = needConfig(); if (!c) return;
    await prepare();
    await ACode.Debugger.start(c);
  }
  async function stop() {
    if (ACode.Debugger && ACode.Debugger.isActive()) await ACode.Debugger.stop();
    if (ACode.Run && ACode.Run.isRunning()) ACode.Run.stop();
  }
  async function build() { await prepare(); await ACode.Run.build(); }

  ACode.RunConfig = { load, current, prepare, run, debug, stop, build, renderToolbar, all: () => configs };

  const A = ACode.actions;
  A.register("run.run", { title: () => hyadeOSI18n.t("acode.toolbar.run", "Run"), icon: "play_arrow", keys: { acode: ["Shift+F10", "Ctrl+Enter"], vscode: ["Ctrl+F5", "Ctrl+Enter"] }, run });
  A.register("run.debug", { title: () => hyadeOSI18n.t("acode.toolbar.debug", "Debug"), icon: "bug_report", keys: { acode: "Shift+F9", vscode: "F5" }, run: debug });
  A.register("run.stop", { title: () => hyadeOSI18n.t("acode.toolbar.stop", "Stop"), icon: "stop", keys: { acode: "Ctrl+F2", vscode: "Shift+F5" }, run: stop });
  A.register("run.build", { title: () => hyadeOSI18n.t("acode.toolbar.build", "Build"), icon: "construction", keys: { acode: "Ctrl+F9", vscode: "Ctrl+Shift+B" }, run: build });
  A.register("run.configs", { title: () => hyadeOSI18n.t("acode.config.edit", "Edit configurations…"), icon: "edit", run: edit });

  document.getElementById("tb-run").addEventListener("click", () => A.run("run.run"));
  document.getElementById("tb-debug").addEventListener("click", () => A.run("run.debug"));
  document.getElementById("tb-stop").addEventListener("click", () => A.run("run.stop"));
  document.getElementById("tb-build").addEventListener("click", () => A.run("run.build"));
  document.getElementById("tb-config").addEventListener("click", event => pickMenu(event.currentTarget));
  ACode.on("project", () => load().catch(error => ACode.fail(error)));
  ACode.on("files-changed", () => { if (ACode.project) { configs = ACodeRunConfigModel.load(ACodeRunConfigModel.serialize(configs), ACode.project.files); if (!configs.length) configs = ACodeRunConfigModel.load(null, ACode.project.files); renderToolbar(); } });
  ACode.on("run-state", renderToolbar);
  ACode.on("settings", renderToolbar);
})();
