// Settings (Ctrl+Alt+S): appearance, editor and keymap, applied as you change them.
(function () {
  "use strict";
  const { el, icon } = ACode;
  const ACCENTS = ["#4c8dff", "#7a5cff", "#b48cff", "#ff5c9a", "#ff8a4c", "#ffcf4c", "#3ddc97", "#4cd5ff"];
  let section = "appearance";

  function change(patch) {
    Object.assign(ACode.settings, patch);
    ACode.settings = ACodeSettingsModel.load(JSON.stringify(ACode.settings));
    ACode.saveSettings();
  }
  const row = (title, text, control) => el("div.set-row", {}, el("div.txt", {}, el("b", {}, title), text ? el("span", {}, text) : null), control);
  const toggle = key => el("button.switch" + (ACode.settings[key] ? ".on" : ""), { role: "switch", "aria-checked": String(!!ACode.settings[key]), onclick: event => { change({ [key]: !ACode.settings[key] }); event.currentTarget.classList.toggle("on", ACode.settings[key]); event.currentTarget.setAttribute("aria-checked", String(ACode.settings[key])); } });
  const seg = (key, options) => {
    const box = el("div.seg");
    const draw = () => { box.innerHTML = ""; options.forEach(([value, label]) => box.append(el("button" + (ACode.settings[key] === value ? ".on" : ""), { onclick: () => { change({ [key]: value }); draw(); } }, label))); };
    draw();
    return box;
  };

  function body(target) {
    target.innerHTML = "";
    const s = ACode.settings;
    if (section === "appearance") {
      const swatches = el("div.swatches");
      const drawSwatches = () => { swatches.innerHTML = ""; ACCENTS.forEach(color => swatches.append(el("button.swatch" + (s.accent === color ? ".on" : ""), { style: { background: color, color }, "aria-label": color, onclick: () => { change({ accent: color }); drawSwatches(); } }))); };
      drawSwatches();
      const size = el("input.range", { type: "range", min: 10, max: 24, value: s.fontSize, oninput: event => { change({ fontSize: Number(event.target.value) }); sizeLabel.textContent = event.target.value + " px"; } });
      const sizeLabel = el("span.kbd", {}, s.fontSize + " px");
      target.append(
        row(hyadeOSI18n.t("acode.settings.accent", "Accent"), hyadeOSI18n.t("acode.settings.accent-text", "The colour of selections, the caret and active things."), swatches),
        row(hyadeOSI18n.t("acode.settings.font-size", "Editor font size"), null, el("div", { style: { display: "flex", alignItems: "center", gap: "10px" } }, size, sizeLabel)),
        row(hyadeOSI18n.t("acode.settings.font", "Editor font"), null, el("input.field", { value: s.fontFamily, onchange: event => change({ fontFamily: event.target.value }) })),
        row(hyadeOSI18n.t("acode.settings.ligatures", "Font ligatures"), hyadeOSI18n.t("acode.settings.ligatures-text", "Draw => and != as single symbols, in fonts that have them."), toggle("ligatures")));
    } else if (section === "editor") {
      target.append(
        row(hyadeOSI18n.t("acode.settings.tab-size", "Indent size"), null, seg("tabSize", [[2, "2"], [4, "4"], [8, "8"]])),
        row(hyadeOSI18n.t("acode.settings.wrap", "Wrap long lines"), null, seg("wordWrap", [["off", hyadeOSI18n.t("acode.settings.off", "Off")], ["on", hyadeOSI18n.t("acode.settings.on", "On")]])),
        row(hyadeOSI18n.t("acode.settings.minimap", "Minimap"), hyadeOSI18n.t("acode.settings.minimap-text", "A small map of the file next to the scrollbar."), toggle("minimap")),
        row(hyadeOSI18n.t("acode.settings.autosave", "Save automatically"), hyadeOSI18n.t("acode.settings.autosave-text", "Files are saved a moment after you stop typing. Ctrl+S always saves."), toggle("autoSave")));
    } else if (section === "keymap") {
      const table = el("table.keys-table");
      const draw = () => {
        table.innerHTML = "";
        for (const action of ACode.actions.all().filter(a => ACode.actions.label(a.id)).sort((a, b) => a.title().localeCompare(b.title()))) {
          table.append(el("tr", {}, el("td", {}, action.title()), el("td", {}, ACode.actions.keysFor(action.id).map(k => el("span.kbd", { style: { marginLeft: "4px" } }, k)))));
        }
      };
      const keymap = el("div.seg");
      const drawSeg = () => { keymap.innerHTML = ""; [["acode", hyadeOSI18n.t("acode.settings.keymap-acode", "ACode")], ["vscode", "VS Code"]].forEach(([value, label]) => keymap.append(el("button" + (ACode.settings.keymap === value ? ".on" : ""), { onclick: () => { change({ keymap: value }); drawSeg(); draw(); } }, label))); };
      drawSeg(); draw();
      target.append(row(hyadeOSI18n.t("acode.settings.keymap", "Keymap"), hyadeOSI18n.t("acode.settings.keymap-text", "ACode's own shortcuts, or the ones you know from VS Code."), keymap), el("div", { style: { marginTop: "10px" } }, table));
    } else {
      const credit = (name, what) => el("div", {}, el("span", {}, name), el("span", {}, what));
      target.append(el("div.empty.about", {},
        el("img.splash-mark", { src: "icon.png", alt: "", style: { width: "72px", height: "72px", animation: "none" } }),
        el("b", { style: { fontSize: "16px" } }, "ACode 2.0"),
        el("p", {}, hyadeOSI18n.t("acode.settings.about-text", "ACode (app code) is a free and open-source IDE for developing hyadeOS applications, by mariowstech.")),
        el("p", {}, hyadeOSI18n.t("acode.settings.about-license", "Licensed under the Apache License, Version 2.0: use it freely, give credit to the original creators and follow the terms of the license.")),
        el("div.credits", {},
          credit("Monaco Editor", "Microsoft · MIT"),
          credit("JSZip", "Stuart Knightley · MIT"),
          credit("Poppins, Inter, JetBrains Mono", "Google Fonts · OFL"),
          credit("Material Symbols", "Google · Apache 2.0"),
          credit(hyadeOSI18n.t("acode.settings.about-requires", "Requirements"), hyadeOSI18n.t("acode.settings.about-requires-text", "Runtime and full desktop access"))),
        el("p", { style: { fontSize: "11.5px", color: "var(--text-3)" } }, hyadeOSI18n.t("acode.settings.about-fonts", "Fonts come from Google Fonts, a trademark of Google LLC. Privacy: developers.google.com/fonts/faq/privacy"))));
    }
  }

  function open(which) {
    if (which) section = which;
    const nav = [["appearance", "palette", hyadeOSI18n.t("acode.settings.appearance", "Appearance")], ["editor", "edit_note", hyadeOSI18n.t("acode.settings.editor", "Editor")], ["keymap", "keyboard", hyadeOSI18n.t("acode.settings.keys", "Keymap")], ["about", "info", hyadeOSI18n.t("acode.settings.about", "About")]];
    return ACode.dialog({
      cls: "settings",
      body: close => {
        const main = el("div.settings-body");
        const navBox = el("nav.settings-nav", {}, el("h2", {}, hyadeOSI18n.t("acode.toolbar.settings", "Settings")));
        const head = el("div.dialog-head", {}, el("h2"), el("button.icon-btn", { "aria-label": hyadeOSI18n.t("acode.common.close", "Close"), onclick: () => close(null) }, icon("close")));
        const draw = () => {
          navBox.querySelectorAll(".rail-item").forEach(b => b.classList.toggle("on", b.dataset.section === section));
          head.firstChild.textContent = nav.find(n => n[0] === section)[2];
          body(main);
        };
        nav.forEach(([id, glyph, label]) => navBox.append(el("button.rail-item", { dataset: { section: id }, onclick: () => { section = id; draw(); } }, icon(glyph), el("span", {}, label))));
        const wrap = document.createDocumentFragment();
        wrap.append(navBox, el("div.settings-main", {}, head, main));
        setTimeout(draw);
        return wrap;
      }
    });
  }

  ACode.Settings = { open };
  ACode.actions.register("settings.open", { title: () => hyadeOSI18n.t("acode.toolbar.settings", "Settings"), icon: "settings", keys: { acode: "Ctrl+Alt+S", vscode: "Ctrl+," }, run: () => open() });
  document.getElementById("tb-settings").addEventListener("click", () => open());
  ACode.on("settings", () => ACode.Editor.renderEmpty && ACode.Editor.renderEmpty());
})();
