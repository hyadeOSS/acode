// Every problem ACode knows about, by where it came from: the editor's own checks ("monaco"),
// `check` ("check"), the running app ("runtime"), the last build ("build") and merge
// conflicts ("git"). The Problems window, the editor markers and the status bar read it.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ACodeProblemsStore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const ORDER = { error: 0, warning: 1, info: 2 };
  // A preview logging in a loop must not grow the list (and the UI) without end.
  const MAX_PER_SOURCE = 500;

  function create() {
    const sources = new Map();
    const listeners = new Set();
    let cache = null;
    const changed = () => { cache = null; listeners.forEach(listener => { try { listener(); } catch (error) {} }); };

    function all() {
      if (cache) return cache;
      const seen = new Set();
      const result = [];
      for (const [source, problems] of sources) {
        for (const problem of problems) {
          const key = `${problem.file}\u0000${problem.line}\u0000${problem.col}\u0000${problem.message}`;
          if (seen.has(key)) continue;
          seen.add(key);
          result.push({ ...problem, severity: ORDER[problem.severity] === undefined ? "error" : problem.severity, source: problem.source || source, origin: source });
        }
      }
      result.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col || ORDER[a.severity] - ORDER[b.severity]);
      return (cache = result);
    }

    return {
      set(source, problems) { sources.set(source, Array.isArray(problems) ? problems.filter(p => p && typeof p.file === "string").slice(0, MAX_PER_SOURCE) : []); changed(); },
      clear(source) { if (sources.delete(source)) changed(); },
      clearFile(source, file) {
        const list = sources.get(source);
        if (list && list.some(p => p.file === file)) { sources.set(source, list.filter(p => p.file !== file)); changed(); }
      },
      all,
      byFile() {
        const groups = {};
        for (const problem of all()) (groups[problem.file] = groups[problem.file] || []).push(problem);
        return groups;
      },
      counts() {
        const counts = { errors: 0, warnings: 0, infos: 0 };
        for (const problem of all()) counts[problem.severity === "error" ? "errors" : problem.severity === "warning" ? "warnings" : "infos"]++;
        return counts;
      },
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
    };
  }

  return { create, MAX_PER_SOURCE };
});
