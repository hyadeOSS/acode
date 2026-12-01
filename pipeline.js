// ACode's pipeline: projects in ~/ACode, templates, checking, building and previews.
// The IDE and the Terminal's `acode` command (apps/terminal/commands.js) both use it, so
// `acode build` and the Build button do the same thing. It only talks to the hyadeOS file
// API (/api/system/files*), which is why ACode has to run on the system's own origin.
//
// In a page it sets window.ACodePipeline. Under Node (tests) it exports a factory that takes
// { fetch, JSZip } so it can run against a stand-in for the server.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else root.ACodePipeline = factory({ fetch: (...args) => root.fetch(...args), window: root });
})(typeof self !== "undefined" ? self : this, function createPipeline(env) {
  "use strict";
  const doFetch = env.fetch;
  const win = env.window || null;
  const HOME = "/home/ACode";
  const CHANNEL = "acode-runtime";
  const META_DIR = ".acode";
  const SKIP_DIRS = new Set([".git", "node_modules", META_DIR]);
  const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|avif|svgz|mp3|wav|ogg|flac|m4a|mp4|webm|mov|woff2?|ttf|otf|eot|zip|gz|7z|rar|pdf|exe|dll|wasm|bin)$/i;
  const MAX_TEXT_BYTES = 2 * 1024 * 1024;
  const JSZIP_LOCAL = "/desktop/assets/vendor/jszip.min.js";
  const JSZIP_URL = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";

  // ------------------------------------------------------------------ server calls
  async function api(url, body, raw) {
    const options = body === undefined ? { cache: "no-store" }
      : raw ? { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const response = await doFetch(url, options);
    let data = {};
    try { data = await response.json(); } catch (error) {}
    if (!response.ok || (data && data.success === false)) {
      const error = new Error((data && data.error) || `request failed (HTTP ${response.status})`);
      error.status = response.status;
      error.code = data && data.code;
      throw error;
    }
    return data;
  }
  const q = value => encodeURIComponent(value);
  const join = (...parts) => parts.filter(Boolean).join("/");
  const splitPath = rel => { const i = rel.lastIndexOf("/"); return i < 0 ? ["", rel] : [rel.slice(0, i), rel.slice(i + 1)]; };
  const dirOf = (project, relDir) => relDir ? `${project.root}/${relDir}` : project.root;
  const list = virtualPath => api(`/api/system/files?path=${q(virtualPath)}`).then(data => data.contents || []);
  const readText = (dir, name) => api(`/api/system/files/content?path=${q(dir)}&name=${q(name)}`).then(data => data.content);
  const writeText = (dir, name, content, createOnly) => api("/api/system/files/content", { path: dir, name, content, createOnly: !!createOnly });
  const mkdir = (dir, name) => api("/api/system/files/create-folder", { path: dir, name });

  async function ensureFolder(virtualPath) {
    const parts = virtualPath.split("/").filter(Boolean); // home, ACode, ...
    let at = "/" + parts[0];
    for (const part of parts.slice(1)) {
      const entries = await list(at);
      if (!entries.some(entry => entry.name === part && entry.type === "folder")) await mkdir(at, part);
      at += "/" + part;
    }
  }

  // ------------------------------------------------------------------ names
  function validName(name) {
    return typeof name === "string" && /^[^/\\\0<>:"|?*\x00-\x1f]+$/.test(name) && name.trim() === name &&
      name !== "." && name !== ".." && name !== "dist" && !name.startsWith(".") && name.length <= 64;
  }
  function appId(name) {
    return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "acode-app";
  }
  function appTitle(project) {
    const html = project && project.files && project.files["index.html"];
    const match = html && html.match(/<title[^>]*>([^<]*)<\/title>/i);
    return (match && match[1].trim()) || (project && project.name) || "";
  }
  const escapeHtml = text => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // ------------------------------------------------------------------ templates
  const WELCOME = `<!--
  Welcome to your hyadeOS app!

  - Run it with the Run button (Ctrl+Enter), or "acode run" in the Terminal.
  - The window frame (move, minimize, maximize, close) is drawn by hyadeOS.
  - Keep the body background transparent to get the system's glass effect.
  - Same-origin system APIs, e.g. fetch('/api/system/networks'), work in the preview.

  Have fun from mariow :D
-->
`;
  const page = (title, body, script) => `${WELCOME}<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="style.css">
</head>
<body>
${body}
    <script src="${script}"></script>
</body>
</html>
`;
  const STYLE = `body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    font-family: 'Poppins', sans-serif;
    color: #fff;
    background: transparent;
}

main { text-align: center; }

h1 { font-weight: 500; color: #0a84ff; }

button {
    font: inherit;
    padding: 10px 22px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 12px;
    background: rgba(10, 132, 255, 0.25);
    color: #fff;
    cursor: pointer;
}

button:hover { background: rgba(10, 132, 255, 0.4); }
`;
  const TEMPLATES = {
    blank: {
      title: "Blank",
      files: name => ({
        "index.html": `${WELCOME}<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(name)}</title>
</head>
<body style="margin: 0; color: #fff; background: transparent; font-family: sans-serif;">
</body>
</html>
`
      })
    },
    app: {
      title: "App",
      files: name => ({
        "index.html": page(escapeHtml(name), `    <main>
        <h1>${escapeHtml(name)}</h1>
        <p>You clicked <strong id="count">0</strong> times.</p>
        <button id="clicker">Click me</button>
    </main>`, "app.js"),
        "style.css": STYLE,
        "app.js": `const count = document.getElementById("count");
let clicks = 0;

document.getElementById("clicker").addEventListener("click", () => {
    clicks++;
    count.textContent = clicks;
});
`
      })
    },
    system: {
      title: "System app",
      files: name => ({
        "index.html": page(escapeHtml(name), `    <main>
        <h1>${escapeHtml(name)}</h1>
        <p>Wi-Fi networks around you:</p>
        <ul id="networks"><li>Looking...</li></ul>
        <button id="refresh">Refresh</button>
    </main>`, "app.js"),
        "style.css": STYLE + `
ul { list-style: none; padding: 0; margin: 0 0 16px; min-width: 260px; }

li { padding: 8px 12px; margin: 4px 0; border-radius: 10px; background: rgba(255, 255, 255, 0.08); }
`,
        "app.js": `// Same-origin system APIs work in the preview: here, the Wi-Fi networks around you.
const networks = document.getElementById("networks");

async function refresh() {
    networks.innerHTML = "<li>Looking...</li>";
    try {
        const response = await fetch("/api/system/networks");
        const data = await response.json();
        const list = Array.isArray(data) ? data : (data.networks || []);
        networks.innerHTML = "";
        for (const network of list) {
            const item = document.createElement("li");
            item.textContent = network.ssid || network.name || String(network);
            networks.appendChild(item);
        }
        if (!list.length) networks.innerHTML = "<li>No networks found</li>";
    } catch (error) {
        networks.innerHTML = "<li>Could not read the networks</li>";
    }
}

document.getElementById("refresh").addEventListener("click", refresh);
refresh();
`
      })
    }
  };

  // ------------------------------------------------------------------ projects
  async function listProjects() {
    await ensureFolder(HOME);
    const entries = await list(HOME);
    return entries.filter(entry => entry.type === "folder" && entry.name !== "dist" && !entry.name.startsWith("."))
      .map(entry => ({ name: entry.name, modified: entry.mtime || null }));
  }

  async function createProject(name, template = "app") {
    if (!validName(name)) throw new Error(`'${name}' can't be a project name`);
    if (!TEMPLATES[template]) throw new Error(`unknown template '${template}'`);
    await ensureFolder(HOME);
    if ((await list(HOME)).some(entry => entry.name.toLowerCase() === name.toLowerCase())) throw new Error(`a project named '${name}' already exists`);
    await mkdir(HOME, name);
    const project = { name, root: `${HOME}/${name}`, files: {}, binary: [] };
    for (const [rel, text] of Object.entries(TEMPLATES[template].files(name))) await saveFile(project, rel, text);
    return project;
  }

  async function loadProject(name) {
    if (!validName(name)) throw new Error(`no project named '${name}'`);
    let top;
    try { top = await list(`${HOME}/${name}`); } catch (error) { throw new Error(`no project named '${name}'`); }
    const project = { name, root: `${HOME}/${name}`, files: {}, binary: [], folders: [] };
    async function walk(relDir, entries) {
      for (const entry of entries) {
        const rel = join(relDir, entry.name);
        if (entry.type === "folder") {
          if (SKIP_DIRS.has(entry.name) && !relDir) continue;
          project.folders.push(rel);
          await walk(rel, await list(dirOf(project, rel)));
        } else if (BINARY_EXT.test(entry.name) || (entry.bytes > MAX_TEXT_BYTES)) {
          project.binary.push(rel);
        } else {
          const text = await readText(dirOf(project, relDir), entry.name);
          // Binary content under an extension we don't know (.glb, .psd...): not text.
          if (text.includes("\0")) project.binary.push(rel);
          else project.files[rel] = text;
        }
      }
    }
    await walk("", top);
    return project;
  }

  async function saveFile(project, rel, text) {
    const [relDir, name] = splitPath(rel);
    if (relDir) await ensureFolder(dirOf(project, relDir));
    await writeText(dirOf(project, relDir), name, text);
    if (project.files) project.files[rel] = text;
  }
  async function createFile(project, rel, text = "") {
    const [relDir, name] = splitPath(rel);
    if (relDir) await ensureFolder(dirOf(project, relDir));
    await writeText(dirOf(project, relDir), name, text, true);
    project.files[rel] = text;
  }
  async function createFolder(project, rel) {
    const [relDir, name] = splitPath(rel);
    await mkdir(dirOf(project, relDir), name);
    if (project.folders && !project.folders.includes(rel)) project.folders.push(rel);
  }
  // To the trash, so a slip can be undone from the Files app.
  async function deleteEntry(project, rel) {
    const [relDir, name] = splitPath(rel);
    await api("/api/system/files/trash", { path: dirOf(project, relDir), names: [name] });
    for (const key of Object.keys(project.files)) if (key === rel || key.startsWith(rel + "/")) delete project.files[key];
    project.binary = project.binary.filter(key => key !== rel && !key.startsWith(rel + "/"));
    if (project.folders) project.folders = project.folders.filter(key => key !== rel && !key.startsWith(rel + "/"));
  }
  async function renameEntry(project, rel, newName) {
    const [relDir, oldName] = splitPath(rel);
    await api("/api/system/files/rename", { path: dirOf(project, relDir), oldName, newName });
    const to = join(relDir, newName);
    const move = key => key === rel ? to : key.startsWith(rel + "/") ? to + key.slice(rel.length) : key;
    project.files = Object.fromEntries(Object.entries(project.files).map(([key, text]) => [move(key), text]));
    project.binary = project.binary.map(move);
    if (project.folders) project.folders = project.folders.map(move);
    return to;
  }
  // Per-project IDE state (.acode/run.json, .acode/breakpoints.json): never built or checked.
  async function readMeta(project, name) {
    try { return await readText(`${project.root}/${META_DIR}`, name); } catch (error) { return null; }
  }
  async function writeMeta(project, name, text) {
    await ensureFolder(`${project.root}/${META_DIR}`);
    await writeText(`${project.root}/${META_DIR}`, name, text);
  }

  // ------------------------------------------------------------------ checking
  const lineCol = (text, index) => {
    const before = text.slice(0, index);
    const line = before.split("\n").length;
    return { line, col: index - before.lastIndexOf("\n") };
  };
  const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "param", "keygen"]);
  const OPTIONAL_END = new Set(["p", "li", "dt", "dd", "option", "optgroup", "tr", "td", "th", "thead", "tbody", "tfoot", "colgroup", "rt", "rp", "html", "head", "body"]);
  const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);
  const isLocal = ref => ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/|\{|\$)/i.test(ref.trim());

  function resolveRef(fromRel, ref) {
    const clean = decodeURIComponentSafe(ref.trim().split(/[?#]/)[0]);
    const [relDir] = splitPath(fromRel);
    const parts = relDir ? relDir.split("/") : [];
    for (const part of clean.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") { if (!parts.length) return null; parts.pop(); } else parts.push(part);
    }
    return parts.join("/");
  }
  function decodeURIComponentSafe(text) { try { return decodeURIComponent(text); } catch (error) { return text; } }
  const exists = (project, rel) => rel !== null && (rel in project.files || project.binary.includes(rel) || (project.folders || []).includes(rel));

  function checkHtml(project, file, text, problems) {
    const add = (index, severity, message) => problems.push({ file, ...lineCol(text, index), severity, message, source: "html" });
    const stack = [];
    const tagRe = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?\]\]>|<!doctype[^>]*>|<\/?([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/gi;
    let match;
    while ((match = tagRe.exec(text))) {
      const name = match[1] && match[1].toLowerCase();
      if (!name) continue;
      const closing = match[0][1] === "/";
      if (!closing) {
        for (const attr of match[2].matchAll(/\s(src|href)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi)) {
          const ref = attr[3] ?? attr[4] ?? attr[5] ?? "";
          if (!isLocal(ref) || (name === "a" && /\.html?$/i.test(ref) === false && !ref.includes("."))) continue;
          const target = resolveRef(file, ref);
          if (!exists(project, target)) add(match.index + attr.index + 1, "error", `'${ref}' is not in this project`);
        }
        if (RAW_TEXT.has(name) && !match[3]) {
          const end = text.toLowerCase().indexOf(`</${name}`, tagRe.lastIndex);
          if (end < 0) { add(match.index, "error", `<${name}> is never closed`); break; }
          const close = text.indexOf(">", end);
          tagRe.lastIndex = close < 0 ? text.length : close + 1; // past </name>, which closes it
          continue;
        }
        if (!VOID.has(name) && !match[3]) stack.push({ name, index: match.index });
        continue;
      }
      if (VOID.has(name)) continue;
      const at = stack.map(item => item.name).lastIndexOf(name);
      if (at < 0) { add(match.index, "warning", `</${name}> closes a tag that is not open`); continue; }
      for (const left of stack.splice(at).slice(1)) {
        if (!OPTIONAL_END.has(left.name)) add(left.index, "warning", `<${left.name}> is not closed before </${name}>`);
      }
    }
    for (const left of stack) if (!OPTIONAL_END.has(left.name)) add(left.index, "warning", `<${left.name}> is never closed`);
  }

  function checkCss(project, file, text, problems) {
    for (const match of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
      if (!isLocal(match[2])) continue;
      if (!exists(project, resolveRef(file, match[2]))) problems.push({ file, ...lineCol(text, match.index), severity: "warning", message: `'${match[2]}' is not in this project`, source: "css" });
    }
    let depth = 0, inComment = false;
    for (let i = 0; i < text.length; i++) {
      if (inComment) { if (text[i] === "*" && text[i + 1] === "/") { inComment = false; i++; } continue; }
      if (text[i] === "/" && text[i + 1] === "*") { inComment = true; i++; continue; }
      if (text[i] === "{") depth++;
      else if (text[i] === "}") { depth--; if (depth < 0) { problems.push({ file, ...lineCol(text, i), severity: "error", message: "'}' without a matching '{'", source: "css" }); depth = 0; } }
    }
    if (depth > 0) problems.push({ file, ...lineCol(text, text.length), severity: "error", message: "a '{' is never closed", source: "css" });
  }

  // JS syntax, as the browser's own parser sees it. The error has no position, so the line is
  // the first one at which the file read so far fails with the same message.
  function syntaxError(code) {
    try { new Function(code); return null; } catch (error) { return error instanceof SyntaxError ? error.message : null; }
  }
  function checkJs(file, text, problems) {
    if (/^\s*(import|export)\b/m.test(text)) return; // a module: new Function can't parse it
    const message = syntaxError(text);
    if (!message) return;
    const lines = text.split("\n");
    let line = lines.length;
    if (!/end of input|Unterminated template/i.test(message)) {
      for (let k = 1; k <= lines.length; k++) {
        if (syntaxError(lines.slice(0, k).join("\n")) === message) { line = k; break; }
      }
    }
    problems.push({ file, line, col: 1, severity: "error", message, source: "js" });
  }

  async function check(project) {
    const problems = [];
    for (const [file, text] of Object.entries(project.files)) {
      if (/\.html?$/i.test(file)) checkHtml(project, file, text, problems);
      else if (/\.css$/i.test(file)) checkCss(project, file, text, problems);
      else if (/\.(m?js|cjs)$/i.test(file)) checkJs(file, text, problems);
    }
    if (!("index.html" in project.files)) problems.push({ file: "index.html", line: 1, col: 1, severity: "warning", message: "the project has no index.html, so Run has nothing to open", source: "acode" });
    const order = { error: 0, warning: 1, info: 2 };
    return problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col || order[a.severity] - order[b.severity]);
  }

  // ------------------------------------------------------------------ building
  async function loadJSZip() {
    if (env.JSZip) return env.JSZip;
    if (win && win.JSZip) return win.JSZip;
    if (!win) throw new Error("JSZip is not available");
    // hyadeOS's own copy first, cdnjs as a fallback. With Monaco's AMD loader on the page,
    // JSZip would register as an AMD module instead of window.JSZip: define is hidden meanwhile.
    const load = src => new Promise((resolve, reject) => {
      const define = win.define;
      win.define = undefined;
      const script = win.document.createElement("script");
      script.src = src;
      script.onload = () => { win.define = define; resolve(); };
      script.onerror = () => { win.define = define; reject(new Error("could not load JSZip")); };
      win.document.head.appendChild(script);
    });
    try { await load(JSZIP_LOCAL); } catch (error) { await load(JSZIP_URL); }
    if (!win.JSZip) await load(JSZIP_URL);
    if (!win.JSZip) throw new Error("could not load JSZip");
    return win.JSZip;
  }

  async function build(project) {
    const problems = await check(project);
    if (problems.some(p => p.severity === "error")) return { ok: false, problems, output: null, count: 0, size: 0 };
    const JSZip = await loadJSZip();
    const zip = new JSZip();
    let count = 0;
    for (const [rel, text] of Object.entries(project.files)) { zip.file(rel, text); count++; }
    for (const rel of project.binary) {
      const response = await doFetch(`/api/system/files/raw?path=${q(dirOf(project, splitPath(rel)[0]))}&name=${q(splitPath(rel)[1])}`);
      if (!response.ok) { problems.push({ file: rel, line: 1, col: 1, severity: "warning", message: "could not be read, so it was left out", source: "build" }); continue; }
      zip.file(rel, await response.arrayBuffer());
      count++;
    }
    const data = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    await ensureFolder(`${HOME}/dist`);
    await api(`/api/system/files/upload-raw?path=${q(`${HOME}/dist`)}&name=${q(`${project.name}.zip`)}&conflict=replace`, data, true);
    return { ok: true, problems, output: `${HOME}/dist/${project.name}.zip`, count, size: data.length };
  }

  // ------------------------------------------------------------------ previews
  function desktopWindow() {
    let w = win;
    try { for (let i = 0; w && i < 5; i++) { if (typeof w.openPopup === "function" && w.document.querySelector(".popup")) return w; if (w.parent === w) break; w = w.parent; } } catch (error) {}
    return null;
  }
  const previewId = name => `acode-preview-${appId(name)}`;
  const previewUrl = (name, entry = "index.html") => `/acode-preview/${q(name)}/${entry.split("/").map(q).join("/")}`;

  function isPreviewOpen(name) {
    const desktop = desktopWindow();
    const popup = desktop && desktop.document.getElementById(previewId(name));
    return !!(popup && popup.classList.contains("active") && popup.style.display !== "none" && !popup.classList.contains("closing"));
  }

  // A window on the desktop with the project's page in it: a <webview> in hyadeOS's own app
  // (its own process, so the debugger can pause it), an <iframe> anywhere else.
  function openPreview(name, { entry = "index.html", query = "", debug = false } = {}) {
    const desktop = desktopWindow();
    if (!desktop) throw new Error("the desktop is not reachable from here");
    const doc = desktop.document;
    const id = previewId(name);
    const url = previewUrl(name, entry) + (query ? (query.startsWith("?") ? query : `?${query}`) : "");
    const useWebview = !!desktop.hyadeOSElectron;
    let popup = doc.getElementById(id);
    if (popup && popup.querySelector(useWebview ? "webview" : "iframe") === null) { popup.remove(); popup = null; }
    if (!popup) {
      popup = doc.createElement("div");
      popup.id = id;
      popup.className = "popup";
      popup.dataset.acodePreview = name;
      const header = doc.createElement("div");
      header.className = "popup-header";
      const title = doc.createElement("span");
      const actions = doc.createElement("div");
      actions.className = "window-actions";
      const action = (icon, cls, handler) => {
        const button = doc.createElement("span");
        button.className = `material-symbols-outlined action-btn ${cls}`;
        button.textContent = icon;
        button.addEventListener("click", handler);
        return button;
      };
      actions.append(
        action("remove", "min-btn", () => desktop.minimizePopup(id)),
        action("crop_square", "max-btn", () => desktop.toggleMaximize(id)),
        action("close", "close-btn", () => desktop.closePopup(id))
      );
      actions.addEventListener("mousedown", event => event.stopPropagation());
      header.append(title, actions);
      const glass = doc.createElement("div");
      glass.className = "popup-glass";
      glass.addEventListener("click", () => desktop.focusPopup(popup));
      const view = doc.createElement(useWebview ? "webview" : "iframe");
      view.className = "popup-frame";
      view.style.background = "transparent";
      view.setAttribute("src", "about:blank");
      if (!useWebview) view.setAttribute("allow", "autoplay; camera; microphone");
      popup.append(header, glass, view);
      doc.body.appendChild(popup);
      void popup.offsetWidth;
    }
    popup.querySelector(".popup-header > span").textContent = `${name}${debug ? " · debug" : ""}`;
    const view = popup.querySelector("webview, iframe");
    view.dataset.defaultSrc = url;
    const running = popup.classList.contains("active") && popup.style.display !== "none";
    if (running) view.setAttribute("src", url);
    desktop.openPopup(id);
    desktop.focusPopup(popup);
    return { popupId: id, popup, view, webview: useWebview ? view : null, url };
  }
  function closePreview(name) {
    const desktop = desktopWindow();
    if (desktop && desktop.document.getElementById(previewId(name))) desktop.closePopup(previewId(name));
  }

  // Where a runtime report points: project, file and position.
  function locate(report) {
    const result = { project: null, file: null, line: report && report.line || 0, col: report && report.col || 0 };
    const pick = value => {
      if (!value) return null;
      let pathname = String(value);
      try { pathname = new URL(pathname, "http://x").pathname; } catch (error) {}
      const match = pathname.match(/^\/acode-preview\/([^/]+)\/?(.*)$/);
      return match ? { project: decodeURIComponentSafe(match[1]), file: decodeURIComponentSafe(match[2]) || "index.html" } : null;
    };
    const from = pick(report && report.file) || pick(report && report.page);
    if (from) { result.project = from.project; result.file = from.file; }
    if (from && report && report.file && !pick(report.file)) result.file = (pick(report.page) || {}).file || "index.html";
    return result;
  }
  // A failed load names the attribute value: find it in the page.
  function resourceLine(text, report) {
    const match = report && String(report.message || "").match(/"([^"]+)"/);
    if (!text || !match) return null;
    const index = text.indexOf(match[1]);
    return index < 0 ? null : lineCol(text, index);
  }

  return {
    CHANNEL, TEMPLATES, HOME,
    validName, appId, appTitle,
    listProjects, createProject, loadProject, saveFile, createFile, createFolder, deleteEntry, renameEntry, readMeta, writeMeta,
    check, build,
    desktopWindow, openPreview, closePreview, isPreviewOpen, previewId, previewUrl, locate, resourceLine
  };
});
