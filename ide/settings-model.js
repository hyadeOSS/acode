// ACode's editor settings (Settings dialog, Ctrl+Alt+S), kept per viewer in localStorage.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ACodeSettingsModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const KEY = "acode.settings";
  const DEFAULTS = Object.freeze({
    fontSize: 13,
    tabSize: 2,
    wordWrap: "off",
    minimap: true,
    keymap: "acode",
    accent: "#4c8dff",
    fontFamily: "JetBrains Mono, Cascadia Code, Consolas, monospace",
    ligatures: true,
    autoSave: true
  });
  const KEYMAPS = ["acode", "vscode"];
  const WRAPS = ["off", "on"];

  const defaults = () => ({ ...DEFAULTS });
  const int = (value, min, max, fallback) => Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;

  function load(raw) {
    const result = defaults();
    let data;
    try { data = JSON.parse(raw); } catch (error) { return result; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return result;
    result.fontSize = int(data.fontSize, 10, 24, result.fontSize);
    result.tabSize = int(data.tabSize, 1, 8, result.tabSize);
    if (WRAPS.includes(data.wordWrap)) result.wordWrap = data.wordWrap;
    if (typeof data.minimap === "boolean") result.minimap = data.minimap;
    if (KEYMAPS.includes(data.keymap)) result.keymap = data.keymap;
    if (typeof data.accent === "string" && /^#[0-9a-f]{6}$/i.test(data.accent)) result.accent = data.accent;
    if (typeof data.fontFamily === "string" && data.fontFamily.trim() && data.fontFamily.length < 200 && !/[;{}<>]/.test(data.fontFamily)) result.fontFamily = data.fontFamily.trim();
    if (typeof data.ligatures === "boolean") result.ligatures = data.ligatures;
    if (typeof data.autoSave === "boolean") result.autoSave = data.autoSave;
    return result;
  }

  function toMonacoOptions(settings) {
    return {
      fontSize: settings.fontSize,
      tabSize: settings.tabSize,
      wordWrap: settings.wordWrap,
      minimap: { enabled: settings.minimap },
      fontFamily: settings.fontFamily,
      fontLigatures: settings.ligatures
    };
  }

  return { KEY, KEYMAPS, defaults, load, toMonacoOptions };
});
