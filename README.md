## ACode (mariowstech/ACode)

ACode (abbr. app code) is the IDE for building hyadeOS apps, laid out like a full desktop IDE and drawn in hyadeOS's own glass style.

- **Welcome screen**: recent projects, New project (App, System app, Blank templates), Open.
- **Editor**: [Monaco](https://github.com/microsoft/monaco-editor) (hyadeOS's own copy), tabs, breadcrumb, auto-save, side-by-side diffs.
- **Tool windows**: Project, Terminal, Run, Debug, Problems, Git, Find.
- **Run/debug configurations**: Run opens the app in a window of its own; Build packs it into `~/ACode/dist/<project>.zip`.
- **Errors as you type**: squiggles, gutter marks and a Problems list, fed by the editor, `check`, the build and the running app.
- **Live debugging** (in the hyadeOS app): breakpoints with conditions, step over/into/out, call stack, variables, watches, a console.
- **Git**: status, diff, stage, commit, branches, log, pull/push/fetch.
- **Search Everywhere** (Shift twice), Go to File, Find in Files with replace, Recent Files, and a Settings dialog with ACode or VS Code keymaps.

Projects live in `~/ACode/<project>`. In ACode's own Terminal, `build`, `run`, `check` and `install` work directly; in the desktop's Terminal they are `acode build`, `acode run` and so on.

### Requirements

A hyadeOS with ACode's system side: the trusted `mariowOS/acode` repo, the `/api/acode/git/*` routes and, for debugging, the `acodeDebug` Electron bridge. On an older hyadeOS, ACode says so instead of opening.

### Layout

- `index.html`, `acode.css`: the screens and the visual language.
- `pipeline.js`: projects, templates, check, build and previews (`window.ACodePipeline`, also used by the Terminal).
- `ide/*.js`: the IDE, one file per part; the `*-model.js` files are pure and tested in hyadeOS's `system/tests/`.
