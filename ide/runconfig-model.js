// Run/debug configurations of a project (.acode/run.json): which page to open, with what query.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ACodeRunConfigModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const defaultFor = files => "index.html" in files ? [{ name: "index.html", entry: "index.html", query: "" }] : [];

  function load(raw, files) {
    files = files || {};
    let data = null;
    try { data = JSON.parse(raw); } catch (error) {}
    if (!Array.isArray(data)) return defaultFor(files);
    const configs = [];
    for (const item of data) {
      if (!item || typeof item.entry !== "string" || !(item.entry in files) || !/\.html?$/i.test(item.entry)) continue;
      const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 60) : item.entry;
      if (configs.some(config => config.name === name)) continue;
      configs.push({ name, entry: item.entry, query: typeof item.query === "string" ? item.query.slice(0, 500) : "" });
    }
    return configs.length ? configs : defaultFor(files);
  }

  const serialize = configs => JSON.stringify(configs.map(({ name, entry, query }) => ({ name, entry, query: query || "" })), null, 2);

  return { load, serialize };
});
