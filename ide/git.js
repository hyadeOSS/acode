// Git: the Git tool window (changes to commit, and the log), the branch widget in the
// toolbar and status bar, and the colours in the Project tree. It all goes through
// /api/acode/git/* (system/lib/acode-git.js), which runs the system's git on this project only.
(function () {
  "use strict";
  const { el, icon } = ACode;
  let state = { repo: null, status: null, error: null };
  let host = null, view = "changes", tabsHost = null, refreshTimer = null, commitDraft = "", amend = false;
  let logEntries = [], logDone = false;

  const git = (op, body) => ACode.api(`/api/acode/git/${op}`, { project: ACode.project.name, ...(body || {}) });

  async function refresh() {
    if (!ACode.project || !ACode.caps.git) return;
    try {
      const result = await git("status");
      state = { repo: result.repo, status: result.status || null, error: null };
    } catch (error) {
      state = { repo: null, status: null, error };
    }
    paint();
  }
  const soon = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 400); };

  function treeState() {
    const map = {};
    if (!state.status) return map;
    for (const f of state.status.files) {
      map[f.path] = f.conflict ? "conflict" : f.untracked ? "untracked" : f.ignored ? "ignored" : f.index === "A" ? "added" : "modified";
    }
    return map;
  }
  function paint() {
    const branch = state.repo ? (state.status && state.status.branch) || hyadeOSI18n.t("acode.git.detached", "detached") : state.repo === false ? hyadeOSI18n.t("acode.git.no-repo", "No Git") : "—";
    const sync = state.status && (state.status.ahead || state.status.behind) ? ` ${state.status.ahead ? "↑" + state.status.ahead : ""}${state.status.behind ? "↓" + state.status.behind : ""}` : "";
    document.getElementById("tb-branch-name").textContent = branch;
    document.getElementById("sb-branch-name").textContent = branch + sync;
    ACode.Project.setGit(treeState());
    const changes = state.status ? state.status.files.filter(f => !f.ignored).length : 0;
    ACode.tools.badge("git", changes, "warn");
    render();
  }

  // ---------------------------------------------------------------- the window
  function render() {
    if (!host) return;
    host.innerHTML = "";
    if (!ACode.caps.git) { host.append(el("div.tool-empty", {}, icon("cloud_off"), hyadeOSI18n.t("acode.git.unavailable", "Git isn't available in this hyadeOS."))); return; }
    if (state.error) {
      host.append(el("div.tool-empty", {}, icon("error"), ACode.errorText(state.error)));
      return;
    }
    if (state.repo === false) {
      host.append(el("div.empty", {}, icon("commit"), el("b", {}, hyadeOSI18n.t("acode.git.not-repo", "This project isn't a Git repository yet.")),
        el("span", {}, hyadeOSI18n.t("acode.git.init-hint", "Start tracking its history: every commit is a snapshot you can go back to.")),
        el("button.btn.primary", { onclick: () => run(hyadeOSI18n.t("acode.git.initializing", "Creating the repository"), () => git("init")) }, icon("add"), hyadeOSI18n.t("acode.git.init", "Create Git repository"))));
      return;
    }
    if (!state.status) { host.append(el("div.tool-empty", {}, hyadeOSI18n.t("acode.common.loading", "Loading…"))); return; }
    if (view === "log") return renderLog();
    const files = state.status.files.filter(f => !f.ignored);
    const staged = files.filter(f => f.staged && !f.conflict);
    const unstaged = files.filter(f => !f.staged || f.worktree !== "." || f.conflict).filter(f => f.untracked || f.conflict || f.worktree !== ".");
    const list = el("div.git-files");
    const group = (title, items, isStaged) => {
      if (!items.length) return;
      list.append(el("div.list-group", { style: { margin: "4px 6px 0" } },
        el("button.check" + (isStaged ? ".on" : ""), { style: { width: "16px", height: "16px", borderRadius: "5px", boxShadow: isStaged ? "none" : "inset 0 0 0 1.5px var(--text-3)", background: isStaged ? "var(--accent)" : "" }, title: isStaged ? hyadeOSI18n.t("acode.git.unstage-all", "Unstage all") : hyadeOSI18n.t("acode.git.stage-all", "Stage all"),
          onclick: () => run(null, () => git(isStaged ? "unstage" : "stage", { files: items.map(f => f.path) })) }),
        el("span", {}, title), el("span.count", {}, String(items.length))));
      for (const f of items) {
        const letter = f.conflict ? "C" : f.untracked ? "U" : (isStaged ? f.index : f.worktree);
        const name = f.path.split("/").pop(), dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
        list.append(el("div.git-file", { title: f.path, ondblclick: () => diff(f.path), oncontextmenu: event => { event.preventDefault(); fileMenu(event, f); } },
          el("span.check" + (isStaged ? ".on" : ""), { onclick: event => { event.stopPropagation(); run(null, () => git(isStaged ? "unstage" : "stage", { files: [f.path] })); } }),
          ACode.fileIcon(name), el("span.path", {}, name, dir ? el("small", {}, dir) : null), el("span.st." + letter, {}, letter)));
      }
    };
    group(hyadeOSI18n.t("acode.git.staged", "Staged"), staged, true);
    group(hyadeOSI18n.t("acode.git.changes", "Changes"), unstaged, false);
    if (!files.length) list.append(el("div.tool-empty", {}, icon("check_circle"), hyadeOSI18n.t("acode.git.clean", "Nothing to commit. Everything is saved in Git.")));
    const message = el("textarea.field", { placeholder: hyadeOSI18n.t("acode.git.message", "Commit message"), oninput: event => { commitDraft = event.target.value; }, onkeydown: event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) commit(false); } });
    message.value = commitDraft;
    const amendSwitch = el("button.switch" + (amend ? ".on" : ""), { role: "switch", "aria-checked": String(amend), onclick: () => { amend = !amend; render(); } });
    const pane = el("div.git-pane", {}, list, el("div.git-commit", {},
      message,
      el("div.row", {}, amendSwitch, el("span", { style: { color: "var(--text-2)", fontSize: "12px" } }, hyadeOSI18n.t("acode.git.amend", "Amend the last commit"))),
      el("div.row", {},
        el("button.btn.primary", { disabled: !staged.length && !amend || null, onclick: () => commit(false) }, icon("check"), hyadeOSI18n.t("acode.git.commit", "Commit")),
        el("button.btn", { disabled: (!staged.length && !amend) || !ACode.caps.admin || null, title: ACode.caps.admin ? null : hyadeOSI18n.t("acode.error.admin-only", "Only an administrator can do this."), onclick: () => commit(true) }, hyadeOSI18n.t("acode.git.commit-push", "Commit and push")))));
    host.append(pane);
  }
  function fileMenu(event, f) {
    ACode.menu({ x: event.clientX, y: event.clientY }, [
      { icon: "difference", label: hyadeOSI18n.t("acode.files.diff", "Show changes"), action: () => diff(f.path) },
      { icon: "open_in_new", label: hyadeOSI18n.t("acode.git.open", "Open file"), action: () => ACode.Editor.open(f.path) },
      { icon: f.staged ? "remove" : "add", label: f.staged ? hyadeOSI18n.t("acode.git.unstage", "Unstage") : hyadeOSI18n.t("acode.git.stage", "Stage"), action: () => run(null, () => git(f.staged ? "unstage" : "stage", { files: [f.path] })) }
    ]);
  }
  async function renderLog() {
    const box = el("div");
    host.append(box);
    if (!logEntries.length && !logDone) await loadLog();
    if (!logEntries.length) { box.append(el("div.tool-empty", {}, icon("history"), hyadeOSI18n.t("acode.git.no-commits", "No commits yet."))); return; }
    for (const entry of logEntries) {
      box.append(el("div.log-row", { title: entry.hash, onclick: () => ACode.dialog({
        title: entry.subject,
        body: el("div.dialog-body", {}, el("div", { style: { display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 14px", fontSize: "12.5px" } },
          el("span", { style: { color: "var(--text-3)" } }, hyadeOSI18n.t("acode.git.hash", "Commit")), el("code", { style: { userSelect: "text" } }, entry.hash),
          el("span", { style: { color: "var(--text-3)" } }, hyadeOSI18n.t("acode.git.author", "Author")), el("span", {}, entry.author),
          el("span", { style: { color: "var(--text-3)" } }, hyadeOSI18n.t("acode.git.date", "Date")), el("span", {}, new Date(entry.date).toLocaleString(hyadeOSI18n.locale)))),
        buttons: [{ label: hyadeOSI18n.t("acode.common.close", "Close"), value: null, primary: true }]
      }) }, el("span.dot"), el("span.subject", {}, entry.subject), el("span.author", {}, entry.author), el("span.date", {}, ACode.relTime(Date.parse(entry.date)))));
    }
    if (!logDone) box.append(el("div", { style: { padding: "8px 12px" } }, el("button.btn", { onclick: async () => { await loadLog(); render(); } }, hyadeOSI18n.t("acode.git.more", "Load more"))));
  }
  async function loadLog() {
    try {
      const result = await git("log", { skip: logEntries.length, limit: 50 });
      logEntries = logEntries.concat(result.entries);
      logDone = result.entries.length < 50;
    } catch (error) { logDone = true; ACode.fail(error); }
  }

  // ---------------------------------------------------------------- operations
  async function run(busyText, work) {
    try {
      const result = busyText ? await ACode.busy(busyText, work) : await work();
      await refresh();
      return result;
    } catch (error) {
      await refresh();
      throw error;
    }
  }
  async function commit(andPush) {
    const message = commitDraft.trim();
    if (!message) { ACode.toast("warn", hyadeOSI18n.t("acode.git.need-message", "Write what this commit changes first.")); return; }
    await ACode.Editor.saveAll();
    try {
      await run(hyadeOSI18n.t("acode.git.committing", "Committing"), () => git("commit", { message, amend }));
    } catch (error) {
      if (error.code === "NO_AUTHOR" && await askIdentity()) return commit(andPush);
      return ACode.fail(error, hyadeOSI18n.t("acode.git.commit-failed", "Couldn't commit"));
    }
    commitDraft = ""; amend = false; logEntries = []; logDone = false;
    ACode.toast("ok", hyadeOSI18n.t("acode.git.committed", "Committed"), message.split("\n")[0]);
    render();
    if (andPush) await network("push");
  }
  async function askIdentity() {
    const values = await ACode.dialog({
      title: hyadeOSI18n.t("acode.git.identity-title", "Who's committing?"),
      body: close => {
        const name = el("input.field", { autofocus: true, placeholder: "Ada Lovelace" });
        const email = el("input.field", { type: "email", placeholder: "ada@example.com" });
        ACode._identity = () => close({ name: name.value.trim(), email: email.value.trim() });
        return el("div.dialog-body", {},
          el("p", { style: { margin: 0, color: "var(--text-2)" } }, hyadeOSI18n.t("acode.git.identity-text", "Git writes a name and an email in every commit. They're saved in this project only.")),
          el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.git.identity-name", "Name")), name),
          el("div", {}, el("label.label", {}, hyadeOSI18n.t("acode.git.identity-email", "Email")), email));
      },
      buttons: [{ label: hyadeOSI18n.t("acode.common.cancel", "Cancel"), value: null }, { label: hyadeOSI18n.t("acode.common.save", "Save"), primary: true, onClick: () => ACode._identity() }]
    });
    if (!values || !values.name || !values.email) return false;
    try { await git("config-identity", values); return true; } catch (error) { ACode.fail(error); return false; }
  }
  async function network(op) {
    if (!ACode.caps.admin) { ACode.toast("warn", hyadeOSI18n.t("acode.error.admin-only", "Only an administrator can do this.")); return; }
    const label = { fetch: hyadeOSI18n.t("acode.git.fetching", "Fetching"), pull: hyadeOSI18n.t("acode.git.pulling", "Pulling"), push: hyadeOSI18n.t("acode.git.pushing", "Pushing") }[op];
    if (op === "pull") await ACode.Editor.saveAll();
    ACode.Run.print("git", "info", `git ${op}…`);
    try {
      const result = await run(label, () => git(op));
      if (result.output) ACode.Run.print("git", "muted", result.output);
      ACode.Run.print("git", "ok", hyadeOSI18n.t("acode.git.done", "Done."));
      ACode.toast("ok", { fetch: hyadeOSI18n.t("acode.git.fetched", "Fetched"), pull: hyadeOSI18n.t("acode.git.pulled", "Up to date"), push: hyadeOSI18n.t("acode.git.pushed", "Pushed") }[op]);
      if (op === "pull") await ACode.Project.refresh();
    } catch (error) {
      ACode.Run.print("git", "error", ACode.errorText(error));
      if (error.output) ACode.Run.print("git", "muted", error.output);
      ACode.fail(error, hyadeOSI18n.t("acode.git.network-failed", "Git couldn't reach the remote"));
      ACode.Run.reveal("git");
    }
  }
  async function checkout(branch, track) {
    if (ACode.Editor.dirty().length) {
      const ok = await ACode.confirm(hyadeOSI18n.t("acode.git.dirty-title", "Save before switching?"), hyadeOSI18n.t("acode.git.dirty-text", "Some files have edits that aren't saved yet. ACode saves them, then switches to {branch}.", { branch }), hyadeOSI18n.t("acode.git.save-switch", "Save and switch"));
      if (!ok) return;
      await ACode.Editor.saveAll();
    }
    try {
      await run(hyadeOSI18n.t("acode.git.switching", "Switching branch"), () => git("checkout", { branch, track: !!track }));
      await ACode.Project.refresh();
      logEntries = []; logDone = false;
      ACode.toast("ok", hyadeOSI18n.t("acode.git.switched", "On {branch} now", { branch: track ? branch.split("/").slice(1).join("/") : branch }));
    } catch (error) { ACode.fail(error, hyadeOSI18n.t("acode.git.switch-failed", "Couldn't switch branch")); }
  }
  async function newBranch() {
    const name = await ACode.prompt(hyadeOSI18n.t("acode.git.new-branch", "New branch"), hyadeOSI18n.t("acode.git.branch-name", "Branch name"), "",
      value => /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._\/+-]+$/.test(value.trim()) ? null : hyadeOSI18n.t("acode.git.branch-bad", "Use letters, numbers, - _ . and / (no spaces)."));
    if (!name) return;
    try { await run(null, () => git("branch-create", { name: name.trim(), checkout: true })); ACode.toast("ok", hyadeOSI18n.t("acode.git.switched", "On {branch} now", { branch: name.trim() })); }
    catch (error) { ACode.fail(error, hyadeOSI18n.t("acode.git.branch-failed", "Couldn't create the branch")); }
  }
  async function branchMenu(anchor) {
    if (state.repo === false) { ACode.tools.show("git"); return; }
    let branches = { current: null, local: [], remote: [] };
    try { branches = await git("branches"); } catch (error) { return ACode.fail(error); }
    const admin = ACode.caps.admin;
    ACode.menu(anchor, [
      { icon: "add", label: hyadeOSI18n.t("acode.git.new-branch", "New branch"), action: newBranch },
      { icon: "download", label: hyadeOSI18n.t("acode.git.pull", "Pull"), kbd: ACode.actions.label("git.pull"), disabled: !admin, action: () => network("pull") },
      { icon: "upload", label: hyadeOSI18n.t("acode.git.push", "Push"), kbd: ACode.actions.label("git.push"), disabled: !admin, action: () => network("push") },
      { icon: "sync", label: hyadeOSI18n.t("acode.git.fetch", "Fetch"), disabled: !admin, action: () => network("fetch") },
      { section: hyadeOSI18n.t("acode.git.local", "Local branches") },
      ...branches.local.map(b => ({ icon: b === branches.current ? "check" : "alt_route", label: b, disabled: b === branches.current, action: () => checkout(b) })),
      branches.remote.length ? { section: hyadeOSI18n.t("acode.git.remote", "Remote branches") } : null,
      ...branches.remote.filter(r => !branches.local.includes(r.split("/").slice(1).join("/"))).map(r => ({ icon: "cloud", label: r, action: () => checkout(r, true) }))
    ]);
  }
  async function diff(rel) {
    try {
      const result = await git("diff", { file: rel });
      const m = ACode.Editor.model(rel);
      ACode.Editor.showDiff(rel, result.head, m ? m.getValue() : result.work);
    } catch (error) { ACode.fail(error); }
  }

  ACode.Git = { refresh, diff, checkout, network, state: () => state };

  ACode.tools.register("git", {
    side: "bottom", icon: "commit", order: 50,
    title: () => hyadeOSI18n.t("acode.tool.git", "Git"),
    keys: { acode: "Alt+9", vscode: "Ctrl+Shift+G" },
    mount({ content, tabs, actions }) {
      host = el("div.tool-pane");
      tabsHost = tabs;
      content.append(host);
      actions.append(
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.git.pull", "Pull"), onclick: () => network("pull") }, icon("download")),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.git.push", "Push"), onclick: () => network("push") }, icon("upload")),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.files.refresh", "Reload from disk"), onclick: () => { logEntries = []; logDone = false; refresh(); } }, icon("refresh")));
      const pick = id => { view = id; ACode.tools.tabs(tabsHost, [{ id: "changes", label: hyadeOSI18n.t("acode.git.tab-changes", "Commit") }, { id: "log", label: hyadeOSI18n.t("acode.git.tab-log", "Log") }], view, pick); render(); };
      pick(view);
    },
    onShow: refresh
  });
  const A = ACode.actions;
  A.register("git.commit", { title: () => hyadeOSI18n.t("acode.git.commit", "Commit"), icon: "check", keys: { acode: "Ctrl+K", vscode: "Ctrl+Alt+K" }, run: () => { view = "changes"; ACode.tools.show("git"); setTimeout(() => host && host.querySelector("textarea") && host.querySelector("textarea").focus(), 60); } });
  A.register("git.push", { title: () => hyadeOSI18n.t("acode.git.push", "Push"), icon: "upload", keys: { acode: "Ctrl+Shift+K", vscode: "Ctrl+Alt+P" }, run: () => network("push") });
  A.register("git.pull", { title: () => hyadeOSI18n.t("acode.git.pull", "Pull"), icon: "download", keys: { acode: "Ctrl+T", vscode: "Ctrl+Alt+L" }, run: () => network("pull") });
  A.register("git.fetch", { title: () => hyadeOSI18n.t("acode.git.fetch", "Fetch"), icon: "sync", run: () => network("fetch") });
  A.register("git.branches", { title: () => hyadeOSI18n.t("acode.toolbar.branches", "Git branches"), icon: "alt_route", run: () => branchMenu(document.getElementById("tb-branch")) });
  A.register("git.new-branch", { title: () => hyadeOSI18n.t("acode.git.new-branch", "New branch"), icon: "add", run: newBranch });

  document.getElementById("tb-branch").addEventListener("click", event => branchMenu(event.currentTarget));
  document.getElementById("sb-branch").addEventListener("click", event => branchMenu(event.currentTarget));
  ACode.on("project", () => { state = { repo: null, status: null, error: null }; logEntries = []; logDone = false; commitDraft = ""; refresh(); });
  ACode.on("saved", soon);
  ACode.on("files-changed", soon);
  window.addEventListener("focus", () => { if (ACode.project) soon(); });
})();
