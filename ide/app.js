// ACode's start: splash while Monaco loads and hyadeOS is asked what it can do, then the
// welcome screen, or straight into a project (`acode open <project>` from the Terminal).
(function () {
  "use strict";
  const { el, icon } = ACode;
  const SPLASH_MIN = 1600; // a launch picture stays up long enough to be seen

  function showScreen(name) {
    ACode.screen = name;
    for (const id of ["splash", "unsupported", "home", "ide"]) {
      const node = document.getElementById(id);
      node.classList.toggle("shown", id === name);
      node.setAttribute("aria-hidden", String(id !== name));
    }
    if (name === "home") ACode.Home.show();
    ACodeWindow.set(name === "ide" ? "ide" : name === "splash" ? "splash" : "welcome");
  }
  ACode.showScreen = showScreen;
  const status = text => { document.getElementById("splash-status").textContent = text; };

  // What this hyadeOS offers: a session on the system's origin (files), the Git routes, and
  // the Electron debugger bridge.
  async function probe() {
    const caps = ACode.caps;
    try {
      const me = await ACode.api("/api/users/me");
      caps.shellOrigin = true;
      caps.admin = !!(me.user && me.user.admin !== false);
    } catch (error) { caps.shellOrigin = false; }
    if (!caps.shellOrigin) return caps;
    try {
      const response = await fetch("/api/acode/git/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project: "" }) });
      caps.git = response.status !== 404;
    } catch (error) { caps.git = false; }
    const desktop = ACode.P.desktopWindow();
    caps.debug = !!(desktop && desktop.hyadeOSElectron && desktop.hyadeOSElectron.acodeDebug);
    return caps;
  }

  async function openProject(name) {
    await (ACode.project ? ACode.Editor.saveAll().catch(() => {}) : null);
    let project;
    try {
      project = await ACode.busy(hyadeOSI18n.t("acode.app.opening", "Opening {name}", { name }), () => ACode.P.loadProject(name));
    } catch (error) {
      ACode.recent.remove(name);
      ACode.fail(error, hyadeOSI18n.t("acode.app.open-failed", "Couldn't open {name}", { name }));
      if (ACode.screen !== "ide") showScreen("home");
      return;
    }
    ACode.project = project;
    ACode.recent.touch(name);
    document.getElementById("tb-project-name").textContent = name;
    const tile = document.getElementById("tb-project-tile");
    tile.textContent = ACode.initials(name);
    tile.style.cssText = ACode.tileStyle(name);
    document.title = `${name} · ACode`;
    showScreen("ide");
    ACode.Editor.openProject(project);
    ACode.emit("project", project);
    if (!firstLayout) { firstLayout = true; ACode.tools.restore(); }
    lastRefresh = Date.now();
  }
  ACode.openProject = openProject;
  let firstLayout = false, lastRefresh = 0;

  async function closeProject() {
    await ACode.Editor.saveAll().catch(() => {});
    if (ACode.Debugger.isActive()) await ACode.Debugger.stop();
    if (ACode.Run.isRunning()) ACode.Run.stop();
    document.title = "ACode";
    showScreen("home");
  }

  function projectMenu(anchor) {
    const recents = ACode.recent.list().filter(r => !ACode.project || r.name !== ACode.project.name).slice(0, 6);
    ACode.menu(anchor, [
      { icon: "add", label: hyadeOSI18n.t("acode.new.title", "New project"), action: () => ACode.Home.newProject() },
      { icon: "folder_open", label: hyadeOSI18n.t("acode.open.title", "Open project"), action: () => ACode.actions.run("project.open") },
      recents.length ? { section: hyadeOSI18n.t("acode.home.recent", "Recent") } : null,
      ...recents.map(r => ({ icon: "history", label: r.name, action: () => openProject(r.name) })),
      "-",
      { icon: "construction", label: hyadeOSI18n.t("acode.toolbar.build", "Build"), kbd: ACode.actions.label("run.build"), action: () => ACode.actions.run("run.build") },
      { icon: "refresh", label: hyadeOSI18n.t("acode.files.refresh", "Reload from disk"), action: () => ACode.actions.run("files.refresh") },
      { icon: "settings", label: hyadeOSI18n.t("acode.toolbar.settings", "Settings"), kbd: ACode.actions.label("settings.open"), action: () => ACode.Settings.open() },
      "-",
      { icon: "logout", label: hyadeOSI18n.t("acode.app.close-project", "Close project"), action: closeProject }
    ]);
  }

  // `acode open <project>` in the Terminal leaves the project's name here.
  function pendingOpen() {
    const request = ACode.storage.get("acode.open", null);
    if (!request || typeof request.project !== "string" || Date.now() - (request.at || 0) > 60000) return null;
    ACode.storage.remove("acode.open");
    return request.project;
  }

  async function boot() {
    const started = Date.now();
    // The splash sketch "boils" with an SVG animation, which CSS can't stop: pause it for reduced motion.
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { const art = document.querySelector(".splash-art"); if (art && art.pauseAnimations) art.pauseAnimations(); }
    await (hyadeOSI18n.ready || Promise.resolve());
    hyadeOSI18n.apply && hyadeOSI18n.apply();
    status(hyadeOSI18n.t("acode.splash.checking", "Checking hyadeOS…"));
    const caps = await probe();
    if (!caps.shellOrigin || !caps.git) {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, SPLASH_MIN - (Date.now() - started))));
      showScreen("unsupported");
      return;
    }
    status(hyadeOSI18n.t("acode.splash.editor", "Starting the editor…"));
    try {
      const monaco = await ACode.Editor.init();
      ACode.emit("monaco-ready", monaco);
    } catch (error) {
      document.getElementById("unsupported-text").textContent = hyadeOSI18n.t("acode.splash.monaco-failed", "The editor couldn't start: {error}", { error: error.message });
      showScreen("unsupported");
      return;
    }
    ACode.tools.initSplitters();
    ACode.RunConfig.renderToolbar();
    await new Promise(resolve => setTimeout(resolve, Math.max(0, SPLASH_MIN - (Date.now() - started))));
    const name = pendingOpen();
    if (name) await openProject(name); else showScreen("home");
  }

  document.getElementById("tb-project").addEventListener("click", event => projectMenu(event.currentTarget));
  window.addEventListener("storage", event => {
    if (event.key !== "acode.open" || ACode.screen === "splash" || ACode.screen === "unsupported") return;
    const name = pendingOpen();
    if (name && (!ACode.project || ACode.project.name !== name || ACode.screen !== "ide")) openProject(name);
  });
  // Files changed by the Terminal or the Files app show up when you come back to ACode.
  window.addEventListener("focus", () => {
    if (ACode.screen !== "ide" || !ACode.project || Date.now() - lastRefresh < 4000) return;
    lastRefresh = Date.now();
    ACode.Project.refresh().catch(() => {});
  });
  window.addEventListener("beforeunload", () => { if (ACode.project) ACode.Editor.saveAll().catch(() => {}); });
  ACode.actions.register("project.close", { title: () => hyadeOSI18n.t("acode.app.close-project", "Close project"), icon: "logout", run: closeProject });
  ACode.actions.register("editor.close", { title: () => hyadeOSI18n.t("acode.tabs.close", "Close"), icon: "close", keys: { acode: "Ctrl+F4", vscode: "Ctrl+W" }, run: () => ACode.Editor.current() && ACode.Editor.close(ACode.Editor.current()) });
  ACode.actions.register("editor.save", { title: () => hyadeOSI18n.t("acode.app.save-all", "Save all"), icon: "save", keys: { acode: "Ctrl+S", vscode: "Ctrl+S" }, run: () => ACode.Editor.saveAll() });
  boot().catch(error => { console.error(error); document.getElementById("unsupported-text").textContent = error.message; showScreen("unsupported"); });
})();
