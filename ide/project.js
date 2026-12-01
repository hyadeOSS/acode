// The Project tool window: the project's files as a tree, with Git colours and error marks,
// a context menu, inline new/rename, and keyboard navigation.
(function () {
  "use strict";
  const { el, icon } = ACode;
  let host = null, selected = null, gitState = {}, expanded = new Set();
  const expandedKey = () => `acode.expanded.${ACode.project.name}`;

  function entries() {
    const project = ACode.project;
    const all = new Map(); // rel -> "file" | "folder"
    const addFolders = rel => { const parts = rel.split("/"); for (let i = 1; i < parts.length; i++) all.set(parts.slice(0, i).join("/"), "folder"); };
    for (const rel of project.folders || []) { all.set(rel, "folder"); addFolders(rel); }
    for (const rel of [...Object.keys(project.files), ...project.binary]) { all.set(rel, "file"); addFolders(rel); }
    return all;
  }
  function children(all, parent) {
    const prefix = parent ? parent + "/" : "";
    const list = [];
    for (const [rel, type] of all) if (rel.startsWith(prefix) && !rel.slice(prefix.length).includes("/") && rel !== parent) list.push({ rel, type, name: rel.slice(prefix.length) });
    return list.sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === "folder" ? -1 : 1);
  }

  function render() {
    if (!host || !ACode.project) return;
    const all = entries();
    const problems = ACode.problems.byFile();
    const errorFiles = new Set(Object.keys(problems).filter(file => problems[file].some(p => p.severity === "error")));
    const tree = el("div.tree", { role: "tree", tabindex: "0", onkeydown: keys });
    const rootRow = el("div.tree-root", {}, el("span.tile", { style: { cssText: ACode.tileStyle(ACode.project.name) + ";width:18px;height:18px;border-radius:6px;display:grid;place-items:center;font-size:9px;color:#fff" } }, ACode.initials(ACode.project.name)), el("span", {}, ACode.project.name), el("span", { style: { color: "var(--text-3)", fontWeight: 400, fontSize: "11.5px" } }, "~/ACode/" + ACode.project.name));
    rootRow.addEventListener("contextmenu", event => { event.preventDefault(); contextMenu(event, "", "folder"); });
    tree.append(rootRow);
    const walk = (parent, depth, into) => {
      for (const item of children(all, parent)) {
        const open = expanded.has(item.rel);
        const git = gitState[item.rel] || (item.type === "folder" ? folderGit(item.rel) : null);
        const hasError = item.type === "file" ? errorFiles.has(item.rel) : [...errorFiles].some(f => f.startsWith(item.rel + "/"));
        const row = el("div.tree-row" + (open ? ".open" : "") + (selected === item.rel ? ".selected" : "") + (git ? ".git-" + git : "") + (hasError ? ".has-error" : ""), {
          role: "treeitem", "aria-expanded": item.type === "folder" ? String(open) : null, dataset: { rel: item.rel, type: item.type },
          style: { paddingLeft: 6 + depth * 14 + "px" },
          onclick: () => { select(item.rel); if (item.type === "folder") toggle(item.rel); else ACode.Editor.open(item.rel, { focus: false }); },
          ondblclick: () => { if (item.type === "file") ACode.Editor.open(item.rel); },
          oncontextmenu: event => { event.preventDefault(); select(item.rel); contextMenu(event, item.rel, item.type); }
        },
        item.type === "folder" ? icon("chevron_right", "twisty") : el("span", { style: { width: "16px", flex: "none" } }),
        item.type === "folder" ? Object.assign(icon(open ? "folder_open" : "folder", "ficon"), { style: "color:#8fb3ff" }) : ACode.fileIcon(item.name),
        el("span.label", {}, item.name),
        hasError && item.type === "file" ? el("span.err-dot") : null);
        into.append(row);
        if (item.type === "folder" && open) {
          const box = el("div.tree-children" + (justOpened === item.rel ? ".anim" : ""), { role: "group" });
          into.append(box);
          walk(item.rel, depth + 1, box);
        }
      }
    };
    walk("", 0, tree);
    justOpened = null;
    const scroll = host.scrollTop;
    host.innerHTML = "";
    host.append(tree);
    host.scrollTop = scroll;
  }
  let justOpened = null;
  function folderGit(rel) {
    const prefix = rel + "/";
    for (const [file, state] of Object.entries(gitState)) if (file.startsWith(prefix) && state !== "ignored") return "modified";
    return null;
  }
  function toggle(rel, force) {
    const open = force === undefined ? !expanded.has(rel) : force;
    if (open) { expanded.add(rel); justOpened = rel; } else expanded.delete(rel);
    ACode.storage.set(expandedKey(), [...expanded]);
    render();
  }
  function select(rel) {
    selected = rel;
    if (!host) return;
    host.querySelectorAll(".tree-row.selected").forEach(row => row.classList.remove("selected"));
    const row = host.querySelector(`.tree-row[data-rel="${CSS.escape(rel)}"]`);
    if (row) { row.classList.add("selected"); row.scrollIntoView({ block: "nearest" }); }
  }
  function reveal(rel) {
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) expanded.add(parts.slice(0, i).join("/"));
    ACode.tools.show("project", false);
    render();
    select(rel);
  }

  function keys(event) {
    const rows = [...host.querySelectorAll(".tree-row")];
    const index = rows.findIndex(row => row.dataset.rel === selected);
    const row = rows[index];
    const go = i => { const next = rows[Math.max(0, Math.min(rows.length - 1, i))]; if (next) select(next.dataset.rel); };
    switch (event.key) {
      case "ArrowDown": go(index + 1); break;
      case "ArrowUp": go(index < 0 ? 0 : index - 1); break;
      case "ArrowRight": if (row && row.dataset.type === "folder") { if (!expanded.has(row.dataset.rel)) toggle(row.dataset.rel, true); else go(index + 1); } break;
      case "ArrowLeft":
        if (row && row.dataset.type === "folder" && expanded.has(row.dataset.rel)) toggle(row.dataset.rel, false);
        else if (selected && selected.includes("/")) select(selected.slice(0, selected.lastIndexOf("/")));
        break;
      case "Enter": if (row) row.dataset.type === "folder" ? toggle(row.dataset.rel) : ACode.Editor.open(row.dataset.rel); break;
      case "F2": if (selected) rename(selected); break;
      case "Delete": if (selected) remove(selected); break;
      default: return;
    }
    event.preventDefault();
  }

  // ---------------------------------------------------------------- file operations
  const parentOf = (rel, type) => type === "folder" ? rel : rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  const exists = rel => entries().has(rel);
  const nameProblem = (name, parent, original) => {
    const value = String(name || "").trim();
    if (!value) return hyadeOSI18n.t("acode.files.name-empty", "Type a name.");
    if (/[\\:*?"<>|\x00-\x1f]/.test(value) || value === "." || value === ".." || value.split("/").some(part => !part || part === "." || part === "..")) return hyadeOSI18n.t("acode.files.name-bad", "That name has characters files can't use.");
    const rel = parent ? `${parent}/${value}` : value;
    if (rel !== original && exists(rel)) return hyadeOSI18n.t("acode.files.name-taken", "Something with this name is already here.");
    return null;
  };
  async function newFile(parent = "") {
    const name = await ACode.prompt(hyadeOSI18n.t("acode.files.new-file", "New file"), hyadeOSI18n.t("acode.files.new-file-label", "Name (folders with /, e.g. js/util.js)"), "", value => nameProblem(value, parent));
    if (!name) return;
    const rel = parent ? `${parent}/${name.trim()}` : name.trim();
    await ACode.P.createFile(ACode.project, rel, "");
    ACode.Editor.fileCreated(rel, "");
    reveal(rel);
    ACode.Editor.open(rel);
    ACode.emit("files-changed");
  }
  async function newFolder(parent = "") {
    const name = await ACode.prompt(hyadeOSI18n.t("acode.files.new-folder", "New folder"), hyadeOSI18n.t("acode.files.name", "Name"), "", value => nameProblem(value, parent));
    if (!name) return;
    let at = parent;
    for (const part of name.trim().split("/")) {
      const rel = at ? `${at}/${part}` : part;
      if (!exists(rel)) await ACode.P.createFolder(ACode.project, rel);
      at = rel;
    }
    reveal(at);
    ACode.emit("files-changed");
  }
  async function rename(rel) {
    const parent = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    const old = rel.split("/").pop();
    const name = await ACode.prompt(hyadeOSI18n.t("acode.files.rename", "Rename"), hyadeOSI18n.t("acode.files.new-name", "New name"), old,
      value => value.includes("/") ? hyadeOSI18n.t("acode.files.no-slash", "A name can't contain /.") : nameProblem(value, parent, rel));
    if (!name || name.trim() === old) return;
    await ACode.Editor.save(rel).catch(() => {});
    const to = await ACode.P.renameEntry(ACode.project, rel, name.trim());
    ACode.Editor.fileRenamed(rel, to);
    if (expanded.has(rel)) { expanded.delete(rel); expanded.add(to); }
    ACode.emit("file-renamed", { from: rel, to });
    reveal(to);
    ACode.emit("files-changed");
  }
  async function remove(rel) {
    const ok = await ACode.confirm(hyadeOSI18n.t("acode.files.delete-title", "Move to the trash?"),
      hyadeOSI18n.t("acode.files.delete-text", "“{name}” goes to the trash. You can restore it from the Files app.", { name: rel }),
      hyadeOSI18n.t("acode.files.delete", "Move to trash"), true);
    if (!ok) return;
    await ACode.P.deleteEntry(ACode.project, rel);
    ACode.Editor.fileDeleted(rel);
    selected = null;
    render();
    ACode.emit("files-changed");
  }

  function contextMenu(event, rel, type) {
    const parent = parentOf(rel, type);
    const isHtml = /\.html?$/i.test(rel);
    ACode.menu({ x: event.clientX, y: event.clientY }, [
      { icon: "note_add", label: hyadeOSI18n.t("acode.files.new-file", "New file"), kbd: ACode.actions.label("files.new"), action: () => newFile(parent).catch(e => ACode.fail(e)) },
      { icon: "create_new_folder", label: hyadeOSI18n.t("acode.files.new-folder", "New folder"), action: () => newFolder(parent).catch(e => ACode.fail(e)) },
      rel ? "-" : null,
      isHtml ? { icon: "play_arrow", label: hyadeOSI18n.t("acode.files.run-page", "Run this page"), action: () => ACode.Run.runEntry(rel) } : null,
      rel && type === "file" && gitState[rel] && gitState[rel] !== "untracked" ? { icon: "difference", label: hyadeOSI18n.t("acode.files.diff", "Show changes"), action: () => ACode.Git && ACode.Git.diff(rel) } : null,
      rel ? { icon: "drive_file_rename_outline", label: hyadeOSI18n.t("acode.files.rename", "Rename"), kbd: "F2", action: () => rename(rel).catch(e => ACode.fail(e)) } : null,
      rel ? { icon: "content_copy", label: hyadeOSI18n.t("acode.tabs.copy-path", "Copy path"), action: () => navigator.clipboard.writeText(rel).catch(() => {}) } : null,
      rel ? "-" : null,
      rel ? { icon: "delete", label: hyadeOSI18n.t("acode.files.delete", "Move to trash"), kbd: "Delete", danger: true, action: () => remove(rel).catch(e => ACode.fail(e)) } : null
    ]);
  }

  async function refresh() {
    const fresh = await ACode.P.loadProject(ACode.project.name);
    Object.assign(ACode.project, { files: fresh.files, binary: fresh.binary, folders: fresh.folders });
    ACode.Editor.syncFromDisk(ACode.project);
    render();
    ACode.emit("files-changed");
  }

  ACode.Project = { render, reveal, refresh, newFile, newFolder, rename, remove, setGit(state) { gitState = state || {}; render(); } };

  ACode.tools.register("project", {
    side: "left", icon: "folder", order: 0,
    title: () => hyadeOSI18n.t("acode.tool.project", "Project"),
    keys: { acode: "Alt+1", vscode: "Ctrl+B" },
    mount({ content, actions }) {
      host = content;
      actions.append(
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.files.locate", "Select the open file"), onclick: () => ACode.Editor.current() && reveal(ACode.Editor.current()) }, icon("my_location")),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.files.new-file", "New file"), onclick: () => newFile(selected ? parentOf(selected, entries().get(selected)) : "").catch(e => ACode.fail(e)) }, icon("note_add")),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.files.collapse", "Collapse all"), onclick: () => { expanded.clear(); ACode.storage.set(expandedKey(), []); render(); } }, icon("unfold_less")),
        el("button.icon-btn", { title: hyadeOSI18n.t("acode.files.refresh", "Reload from disk"), onclick: () => refresh().catch(e => ACode.fail(e)) }, icon("refresh")));
      render();
    },
    focus: () => host && host.querySelector(".tree") && host.querySelector(".tree").focus()
  });
  ACode.actions.register("files.new", { title: () => hyadeOSI18n.t("acode.files.new-file", "New file"), icon: "note_add", keys: { acode: "Alt+Insert", vscode: "Ctrl+Alt+N" }, run: () => newFile(ACode.Editor.current() && ACode.Editor.current().includes("/") ? ACode.Editor.current().slice(0, ACode.Editor.current().lastIndexOf("/")) : "") });
  ACode.actions.register("files.refresh", { title: () => hyadeOSI18n.t("acode.files.refresh", "Reload from disk"), icon: "refresh", run: refresh });

  ACode.on("project", () => { expanded = new Set(ACode.storage.get(expandedKey(), [])); selected = null; gitState = {}; render(); });
  ACode.on("active", rel => { if (rel && host) select(rel); });
  ACode.on("reveal-in-tree", reveal);
  ACode.problems.subscribe(() => { clearTimeout(ACode.Project._t); ACode.Project._t = setTimeout(render, 150); });
})();
