// Search Everywhere's fuzzy ranking and Find in Files.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ACodeSearchModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const MAX_FILE = 1024 * 1024;
  const MAX_RESULTS = 2000;

  // Letters of the query in order. Word starts, path segments and runs score higher; a short
  // text and a match in the file name (after the last /) beat a long path.
  function fuzzyScore(query, text) {
    query = String(query || "").toLowerCase().replace(/\s+/g, "");
    const lower = String(text || "").toLowerCase();
    if (!query) return 0;
    const nameStart = lower.lastIndexOf("/") + 1;
    let score = 0, at = 0, run = 0;
    for (const ch of query) {
      const found = lower.indexOf(ch, at);
      if (found < 0) return null;
      const prev = lower[found - 1];
      if (found === at) { run++; score += 4 * run; } else run = 0;
      if (found === 0 || prev === "/" || prev === "-" || prev === "_" || prev === "." || prev === " ") score += 6;
      if (found >= nameStart) score += 2;
      at = found + 1;
    }
    // The whole query inside the file name beats letters spread over the folders.
    if (nameStart > 0 && inOrder(query, lower.slice(nameStart))) score += 20;
    else if (nameStart === 0) score += 20;
    return score - lower.length * 0.1;
  }
  function inOrder(query, text) {
    let at = 0;
    for (const ch of query) { at = text.indexOf(ch, at); if (at < 0) return false; at++; }
    return true;
  }

  function rank(query, items, limit = 50) {
    const scored = [];
    for (const item of items) {
      const score = fuzzyScore(query, item.label);
      if (score !== null) scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
    return scored.slice(0, limit).map(entry => entry.item);
  }

  const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function pattern(opts) {
    if (!opts || !opts.query) return null;
    let source = opts.regex ? opts.query : escapeRegex(opts.query);
    if (opts.wholeWord) source = `\\b(?:${source})\\b`;
    try { return new RegExp(source, opts.caseSensitive ? "g" : "gi"); } catch (error) { return null; }
  }

  function findInFiles(files, opts) {
    const re = pattern(opts);
    const results = [];
    if (!re) return results;
    for (const file of Object.keys(files).sort()) {
      const text = files[file];
      if (typeof text !== "string" || text.length > MAX_FILE || text.includes("\0")) continue;
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        re.lastIndex = 0;
        let match;
        while ((match = re.exec(lines[i]))) {
          results.push({ file, line: i + 1, col: match.index + 1, length: match[0].length, preview: lines[i].slice(0, 300) });
          if (results.length >= MAX_RESULTS) return results;
          if (!match[0].length) re.lastIndex++;
        }
      }
    }
    return results;
  }

  function replacePreview(text, opts, replacement) {
    const re = pattern(opts);
    if (!re) return text;
    return opts.regex ? text.replace(re, replacement) : text.replace(re, () => replacement);
  }

  return { fuzzyScore, rank, findInFiles, replacePreview, MAX_FILE };
});
