// The welcome screen: recent projects, New project, Open, and a few things to customize and learn.
(function () {
  "use strict";
  const { el, icon } = ACode;
  let tab = "projects", query = "", projects = [], branches = {};

  async function load() {
    try { projects = await ACode.P.listProjects(); }
    catch (error) { projects = []; ACode.fail(error, hyadeOSI18n.t("acode.home.list-failed", "Couldn't read ~/ACode")); }
    render();
    // Branch chips for the recent ones, in the background.
    if (!ACode.caps.git) return;
    for (const item of ACode.recent.list().slice(0, 8)) {
      if (!projects.some(p => p.name === item.name) || branches[item.name] !== undefined) continue;
      ACode.api("/api/acode/git/status", { project: item.name }).then(result => {
        branches[item.name] = result.repo && result.status ? result.status.branch : null;
        if (ACode.screen === "home") render();
      }).catch(() => { branches[item.name] = null; });
    }
  }

  function render() {
    const main = document.getElementById("home-main");
    main.innerHTML = "";
    document.querySelectorAll("[data-home-tab]").forEach(b => b.classList.toggle("on", b.dataset.homeTab === tab));
    if (tab === "learn") return renderLearn(main);
    const search = el("input.field", { placeholder: hyadeOSI18n.t("acode.home.search", "Search projects"), value: query, oninput: event => { query = event.target.value; drawList(); } });
    main.append(el("div.home-head", {},
      el("h1", {}, hyadeOSI18n.t("acode.home.welcome", "Welcome to ACode")),
      el("div.home-search", {}, icon("search"), search),
      el("button.btn", { onclick: openDialog }, icon("folder_open"), hyadeOSI18n.t("acode.home.open", "Open")),
      el("button.btn.primary", { onclick: () => newProject() }, icon("add"), hyadeOSI18n.t("acode.home.new", "New project"))));
    const list = el("div.home-list");
    main.append(list);
    main.append(el("div.home-foot", {}, el("span", {}, hyadeOSI18n.t("acode.home.where", "Projects live in ~/ACode")), el("span", {}, hyadeOSI18n.t("acode.home.terminal-tip", "Terminal: acode new, acode build, acode run"))));
    const drawList = () => {
      list.innerHTML = "";
      const q = query.trim().toLowerCase();
      const names = new Set(projects.map(p => p.name));
      const recent = ACode.recent.list().filter(r => names.has(r.name));
      const others = projects.filter(p => !recent.some(r => r.name === p.name));
      const match = name => !q || name.toLowerCase().includes(q);
      if (!projects.length) {
        list.append(el("div.empty", {}, icon("rocket_launch"), el("b", {}, hyadeOSI18n.t("acode.home.empty-title", "No projects yet")),
          el("span", {}, hyadeOSI18n.t("acode.home.empty-text", "Create your first hyadeOS app: it opens in a window of its own when you press Run.")),
          el("button.btn.primary", { onclick: () => newProject() }, icon("add"), hyadeOSI18n.t("acode.home.new", "New project"))));
        return;
      }
      let delay = 0;
      const section = (title, items) => {
        const shown = items.filter(item => match(item.name));
        if (!shown.length) return;
        list.append(el("div.home-section", {}, title));
        for (const item of shown) list.append(row(item, delay++));
      };
      section(hyadeOSI18n.t("acode.home.recent", "Recent"), recent.map(r => ({ name: r.name, when: r.openedAt, recent: true })));
      section(recent.length ? hyadeOSI18n.t("acode.home.others", "Other projects") : hyadeOSI18n.t("acode.home.projects", "Projects"), others.map(p => ({ name: p.name, when: p.modified })));
      if (!list.childElementCount) list.append(el("div.empty", {}, icon("search_off"), el("b", {}, hyadeOSI18n.t("acode.home.no-match", "No project matches “{query}”", { query }))));
    };
    drawList();
    setTimeout(() => search.focus());
  }
  function row(item, delay) {
    const branch = branches[item.name];
    return el("div.project-row", { style: { animationDelay: Math.min(delay, 12) * 30 + "ms" }, tabindex: "0", role: "button",
      onclick: () => ACode.openProject(item.name), onkeydown: event => { if (event.key === "Enter") ACode.openProject(item.name); } },
      el("div.project-tile", { style: { cssText: ACode.tileStyle(item.name) } }, ACode.initials(item.name)),
      el("div.project-meta", {}, el("b", {}, item.name), el("span", {}, "~/ACode/" + item.name)),
      branch ? el("span.chip", {}, icon("alt_route"), branch) : null,
      el("span.project-when", {}, ACode.relTime(item.when)),
      el("button.icon-btn.row-more", { "aria-label": hyadeOSI18n.t("acode.home.more", "More"), onclick: event => {
        event.stopPropagation();
        ACode.menu(event.currentTarget, [
          { icon: "open_in_new", label: hyadeOSI18n.t("acode.home.open-one", "Open"), action: () => ACode.openProject(item.name) },
          { icon: "play_arrow", label: hyadeOSI18n.t("acode.home.run", "Open and run"), action: () => ACode.openProject(item.name).then(() => ACode.actions.run("run.run")) },
          item.recent ? { icon: "history_toggle_off", label: hyadeOSI18n.t("acode.home.forget", "Remove from recent"), action: () => { ACode.recent.remove(item.name); render(); } } : null
        ]);
      } }, icon("more_horiz")));
  }

  function renderLearn(main) {
    main.append(el("div.home-head", {}, el("h1", {}, hyadeOSI18n.t("acode.home.learn", "Learn"))));
    const tip = (glyph, title, text) => el("div.template", { style: { cursor: "default" } }, icon(glyph), el("b", {}, title), el("span", {}, text));
    main.append(el("div", { style: { display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" } },
      tip("search", hyadeOSI18n.t("acode.learn.search", "Press Shift twice"), hyadeOSI18n.t("acode.learn.search-text", "Search Everywhere finds files, functions and every action of ACode.")),
      tip("terminal", hyadeOSI18n.t("acode.learn.terminal", "Two terminals, one pipeline"), hyadeOSI18n.t("acode.learn.terminal-text", "In ACode's Terminal, just type build or run. In the desktop's Terminal, it's acode build and acode run.")),
      tip("bug_report", hyadeOSI18n.t("acode.learn.debug", "Debug live"), hyadeOSI18n.t("acode.learn.debug-text", "Click left of a line number for a breakpoint, press Debug, then step with F8 and F7 and watch the variables.")),
      tip("report", hyadeOSI18n.t("acode.learn.problems", "Errors as you type"), hyadeOSI18n.t("acode.learn.problems-text", "Squiggles show mistakes right away. Errors from the running app land in Problems too: click one to jump there.")),
      tip("commit", hyadeOSI18n.t("acode.learn.git", "Git built in"), hyadeOSI18n.t("acode.learn.git-text", "Commit with Ctrl+K, switch branches from the toolbar, and see every change side by side.")),
      tip("construction", hyadeOSI18n.t("acode.learn.build", "Build to share"), hyadeOSI18n.t("acode.learn.build-text", "Build packs the project into ~/ACode/dist/<name>.zip, ready to install or send."))));
  }

  // ---------------------------------------------------------------- new / open
  async function newProject() {
    let template = "app";
    const templates = [
      ["app", "widgets", hyadeOSI18n.t("acode.new.app", "App"), hyadeOSI18n.t("acode.new.app-text", "A page, its style and its script, ready to run.")],
      ["system", "settings_input_antenna", hyadeOSI18n.t("acode.new.system", "System app"), hyadeOSI18n.t("acode.new.system-text", "Uses hyadeOS's APIs: lists the Wi-Fi networks around you.")],
      ["blank", "draft", hyadeOSI18n.t("acode.new.blank", "Blank"), hyadeOSI18n.t("acode.new.blank-text", "Just an index.html to start from.")]];
    const result = await ACode.dialog({
      title: hyadeOSI18n.t("acode.new.title", "New project"),
      body: close => {
        const name = el("input.field", { autofocus: true, placeholder: "My App", spellcheck: "false" });
        const hint = el("div.hint", {}, "~/ACode/…");
        const cards = el("div.templates");
        const draw = () => {
          cards.innerHTML = "";
          templates.forEach(([id, glyph, title, text]) => cards.append(el("button.template" + (template === id ? ".on" : ""), { onclick: () => { template = id; draw(); } }, icon(glyph), el("b", {}, title), el("span", {}, text))));
        };
        draw();
        const submit = () => {
          const problem = ACode.validProjectName(name.value.trim()) || (projects.some(p => p.name.toLowerCase() === name.value.trim().toLowerCase()) ? hyadeOSI18n.t("acode.new.exists", "There's already a project with this name.") : null);
          if (problem) { hint.textContent = problem; hint.classList.add("error"); name.classList.add("invalid"); return; }
          close({ name: name.value.trim(), template });
        };
        name.addEventListener("input", () => { hint.classList.remove("error"); name.classList.remove("invalid"); hint.textContent = "~/ACode/" + (name.value.trim() || "…"); });
        name.addEventListener("keydown", event => { if (event.key === "Enter") submit(); });
        ACode._newProject = submit;
        return el("div.dialog-body", {}, el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.new.name", "Name")), name, hint), el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.new.template", "Template")), cards));
      },
      buttons: [{ label: hyadeOSI18n.t("acode.common.cancel", "Cancel"), value: null }, { label: hyadeOSI18n.t("acode.new.create", "Create"), primary: true, onClick: () => ACode._newProject() }]
    });
    if (!result) return;
    try {
      await ACode.busy(hyadeOSI18n.t("acode.new.creating", "Creating the project"), () => ACode.P.createProject(result.name, result.template));
      await ACode.openProject(result.name);
    } catch (error) { ACode.fail(error, hyadeOSI18n.t("acode.new.failed", "Couldn't create the project")); }
  }
  async function openDialog() {
    if (!projects.length) await load();
    const items = projects.map(p => ({ label: p.name, detail: "~/ACode/" + p.name, run: () => ACode.openProject(p.name) }));
    await ACode.dialog({
      title: hyadeOSI18n.t("acode.open.title", "Open project"),
      body: close => {
        const list = el("div", { style: { display: "flex", flexDirection: "column", gap: "2px", maxHeight: "50vh", overflow: "auto" } });
        if (!items.length) list.append(el("div.tool-empty", {}, hyadeOSI18n.t("acode.home.empty-title", "No projects yet")));
        items.forEach((item, i) => list.append(row({ name: item.label, when: projects[i].modified }, i)));
        list.addEventListener("click", event => { if (event.target.closest(".project-row") && !event.target.closest(".row-more")) close(true); });
        return el("div.dialog-body", {}, el("p", { style: { margin: 0, color: "var(--text-2)" } }, hyadeOSI18n.t("acode.open.text", "Projects are the folders in ~/ACode. To open something else, copy it there with the Files app.")), list);
      }
    });
  }

  ACode.Home = { show: load, render, newProject, openDialog };
  document.querySelectorAll("[data-home-tab]").forEach(button => button.addEventListener("click", () => { tab = button.dataset.homeTab; render(); }));
  // Customize is the Settings window itself, as in JetBrains IDEs.
  document.getElementById("home-customize").addEventListener("click", () => ACode.Settings.open());
  ACode.actions.register("project.new", { title: () => hyadeOSI18n.t("acode.new.title", "New project"), icon: "add", run: newProject });
  ACode.actions.register("project.open", { title: () => hyadeOSI18n.t("acode.open.title", "Open project"), icon: "folder_open", run: async () => { await load(); openDialog(); } });
})();
