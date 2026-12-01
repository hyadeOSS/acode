// The Terminal tool window: hyadeOS's own Terminal in its ACode mode
// (apps/terminal/index.html?mode=acode). There, build, run, check and install work on
// this project directly; the desktop's Terminal still needs `acode build` and so on.
(function () {
  "use strict";
  const { el } = ACode;
  let frame = null, content = null;

  function load() {
    if (!content || !ACode.project) return;
    const name = ACode.project.name;
    const src = `/desktop/apps/terminal/index.html?mode=acode&project=${encodeURIComponent(name)}&cwd=${encodeURIComponent(`/home/ACode/${name}`)}`;
    if (frame && frame.dataset.project === name) return;
    if (frame) frame.remove();
    frame = el("iframe.terminal-frame", { src, title: hyadeOSI18n.t("acode.tool.terminal", "Terminal"), dataset: { project: name } });
    content.append(frame);
  }
  function post(message) {
    try { frame && frame.contentWindow && frame.contentWindow.postMessage(message, location.origin); } catch (error) {}
  }
  // Types a command for the user, as if they had typed it.
  function runCommand(command) {
    ACode.tools.show("terminal");
    setTimeout(() => post({ type: "acode-run-command", command }), frame && frame.dataset.ready ? 0 : 900);
  }

  window.addEventListener("message", event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin || !event.data) return;
    if (event.data.type === "terminal-ready") frame.dataset.ready = "1";
    if (event.data.type === "acode-close-terminal") ACode.tools.hide("terminal");
  });

  ACode.Terminal = { runCommand };
  ACode.tools.register("terminal", {
    side: "bottom", icon: "terminal", order: 10,
    title: () => hyadeOSI18n.t("acode.tool.terminal", "Terminal"),
    keys: { acode: "Alt+F12", vscode: "Ctrl+`" },
    mount(parts) {
      content = parts.content;
      parts.actions.append(el("button.icon-btn", { title: hyadeOSI18n.t("acode.terminal.restart", "New session"), onclick: () => { if (frame) { frame.remove(); frame = null; } load(); } }, ACode.icon("restart_alt")));
      load();
    },
    focus: () => { try { frame && frame.contentWindow.focus(); } catch (error) {} }
  });
  ACode.on("project", () => {
    if (!frame) return;
    if (frame.dataset.project !== ACode.project.name) { frame.remove(); frame = null; if (ACode.tools.isShown("terminal")) load(); }
  });
  ACode.on("files-changed", () => {});
})();
