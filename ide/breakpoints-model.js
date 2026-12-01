// Line breakpoints of a project (.acode/breakpoints.json). Lines are 1-based, as in the editor.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ACodeBreakpointsModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const make = (file, line, condition = "", enabled = true) => ({ file, line, condition, enabled });
  const sort = list => list.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  function load(raw) {
    let data;
    try { data = JSON.parse(raw); } catch (error) { return []; }
    if (!Array.isArray(data)) return [];
    const list = [];
    for (const item of data) {
      if (!item || typeof item.file !== "string" || !Number.isInteger(item.line) || item.line < 1) continue;
      if (list.some(b => b.file === item.file && b.line === item.line)) continue;
      list.push(make(item.file, item.line, typeof item.condition === "string" ? item.condition : "", item.enabled !== false));
    }
    return sort(list);
  }
  const serialize = list => JSON.stringify(list, null, 2);

  function toggle(list, file, line) {
    return list.some(b => b.file === file && b.line === line)
      ? list.filter(b => !(b.file === file && b.line === line))
      : sort([...list, make(file, line)]);
  }
  const setCondition = (list, file, line, condition) => list.map(b => b.file === file && b.line === line ? { ...b, condition: String(condition || "") } : b);
  const setEnabled = (list, file, line, enabled) => list.map(b => b.file === file && b.line === line ? { ...b, enabled: !!enabled } : b);

  // An edit at startLine changed the file's length by delta lines. Breakpoints below follow it;
  // ones on deleted lines land on startLine. Two that meet become one.
  function shiftForEdit(list, file, startLine, delta) {
    if (!delta) return list;
    const result = [];
    for (const b of list) {
      let line = b.line;
      if (b.file === file && line > startLine) {
        if (delta < 0 && line <= startLine - delta) line = startLine;
        else line += delta;
      }
      if (!result.some(other => other.file === b.file && other.line === line)) result.push({ ...b, line });
    }
    return sort(result);
  }

  const renameFile = (list, from, to) => list.map(b => b.file === from ? { ...b, file: to } : b.file.startsWith(from + "/") ? { ...b, file: to + b.file.slice(from.length) } : b);

  return { load, serialize, toggle, setCondition, setEnabled, shiftForEdit, renameFile };
});
