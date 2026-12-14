# Shirone Studio

English | [简体中文](README.zh-CN.md)

> [!IMPORTANT]
> **This project is AI-generated.**
> Every line of source code, test, document and commit message in this repository was produced by
> **AI coding agents** working from human direction, review and decisions. It is not a hand-written
> project: review and use it as AI-generated software. See [AI disclosure](#ai-disclosure).

Standalone desktop editor for a [Shirone](https://github.com/LyraVoid/Shirone) site, built as
Tauri 2 + Svelte 5 + TypeScript with a Cordis-style plugin architecture.

The editor is content-type oriented: posts are one plugin, not a hard-coded assumption. It is
designed to grow toward moments, series, about pages, timelines and other structured data pages.

## Status

| Milestone | Status |
| --- | --- |
| M0 scaffold and Tauri shell | done |
| M1 Cordis kernel, composition loader, plugin manager | done |
| M2 content type registry and project layout | done |
| M3 Shirone Markdown syntax manifest | done |
| M4 frontmatter codec and field schema | done |
| M5 host bridge, posts and series | done |
| M6 type-driven editor with hidden frontmatter | done |
| M7 content information panel and auto `updated` | done |
| M8 algorithm templates and new-content wizard | done |
| M9 moments and about | done |
| M10 Luogu / Codeforces / AtCoder metadata | done |
| M11 syntax-aware formatting lint | done |
| M12 Markdown / KaTeX / Mermaid preview | done |
| M13 plugin manager and Git contract | done |
| M14 docs and timeline contract | done |
| M15 Git panel, image paste and autosave | done |

## Prerequisites

- Windows 10/11 x64 with WebView2
- Node.js 22+ and pnpm 12+
- Rust stable (`stable-msvc`)
- Microsoft Visual Studio Build Tools with the C++ workload

## Development

```bash
pnpm install
pnpm test
pnpm tauri dev
```

`pnpm test` runs all workspace tests. `pnpm build` builds the frontend only; `pnpm tauri build`
produces the desktop bundle.

Use Ctrl+P to find content by title, slug, or tag, with an optional drafts-only filter.
Open an existing contest write-up and use the document toolbar to append missing problems.
Use **发布检查** in an article toolbar to review the draft flag, scheduled date, lint count,
missing local images and related Git changes. Clearing the draft flag saves the article and
keeps its scheduled date. Use the Git panel to commit or push.

Pushing a stable version tag that matches the package versions runs the Windows Release
workflow, which builds and uploads the x64 NSIS installer. Use the workflow's manual
trigger to retry an existing tag.

On a restricted Windows environment where the default temp directory is not writable by
esbuild, set `TEMP` and `TMP` to a project-local directory before building:

```bash
mkdir .tmp
TEMP=.tmp TMP=.tmp pnpm build
```

## Using the editor

1. Set the workspace root to the Blog checkout (the directory containing `shirones/content` or
   `src/content`).
2. Choose a post in the sidebar. The editor shows the Markdown body; frontmatter is edited in the
   right panel. Switching to source mode (`切到源码`) shows the whole file, frontmatter included,
   for exact edits.
3. `Ctrl+S` saves. `updated` is maintained automatically when the body changes, the post is not
   a draft, and `published` is not in the future; disable “自动修改于” to edit it manually.
4. “新建” opens 单题题解 / 整赛题解 / 板子笔记 / 随笔 / 空白文章 / 新建系列 / 发一条瞬间. For
   algorithm templates, pick a platform and fetch the problem title/slug/tags before creating.
   系列 and 心情图标 are dropdowns; the series list comes from the existing series.
5. Formatting issues appear as editor underlines and gutter markers; the status bar shows the
   current count. Quick fixes are available from the CodeMirror lint action.
6. The right panel has a preview tab (Markdown, GFM, KaTeX, Mermaid, directives). Local images
   such as `./cover.png` resolve relative to the post bundle; `/images/...` resolves under
   `public/`. Raw `<video>` / `<audio>` elements use the same Tauri asset protocol.
7. “设置” holds the app options (workspace root, autosave) and every plugin's settings. Plugin
   rows start collapsed and expand to their fields (Luogu cookie, editor font size, default
   category/draft for blank posts, default moment tags, default series status, lint enabled). The
   plugin list lives there too: core plugins are locked, optional ones toggle without a restart.
8. “Git” opens the repository panel: branch, changed files, per-file diff, staging, committing the
   selected paths and pushing. Authentication is whatever Git already uses (credential manager or
   SSH); prompts are disabled, so a missing credential shows up as an error, not a hang.
9. Right-click a sidebar item (or use the delete button in the document bar) to remove content
   after a confirmation; posts delete their bundle and moments their image folder.
10. Pasting or dropping an image stores it under the post's `img/` directory and inserts the
   Markdown reference. Autosave writes 1.2s after the last edit; returning to the window reloads a
   clean buffer that changed on disk, and an unsaved buffer raises a reload/overwrite banner instead
   of overwriting it.

## Plugin composition

`compose.yml` is the source of truth for the enabled plugin list. Built-in plugins are local
workspace packages; the app does not install remote plugin code in v1. See
[docs/plugin-authoring.md](docs/plugin-authoring.md).

## Documentation

- [Content type contract](docs/content-types.md)
- [Timeline data contract](docs/timeline-contract.md)
- [Plugin authoring](docs/plugin-authoring.md)
- [Shirone syntax reference](docs/syntax-reference.md)
- [Signing the installers](docs/signing.md)
- [Changelog](CHANGELOG.md)

## WebView2 profile location

Launching the app from a sandboxed shell (the DSH harness shell is one) fails with
`WebView2 error: WindowsError(0x8000FFFF)` and no window. `msedgewebview2.exe` itself aborts in
`msedge.dll` with `0x80000003` (`STATUS_BREAKPOINT`, a failed Chromium `CHECK`). The sandbox only
allows writes inside the workspace, and the WebView2 browser process cannot create or write its
user-data profile outside of it.

Evidence, all measured on the same build:

- Inside the sandbox, a profile under `%LOCALAPPDATA%`, `%USERPROFILE%` or even `C:\Temp` crashes
  the browser process; a profile inside the repository opens the window with two renderer
  processes.
- The same executable launched through Task Scheduler (outside the sandbox) with its default
  `%LOCALAPPDATA%` profile opens the window immediately on the stock runtime 155.0.4283.62.
- The runtime version is a red herring: 155 and 156, `--no-sandbox`, `--disable-gpu`,
  `--disable-gpu-sandbox`, `--single-process` and disabling `RendererCodeIntegrity` all behave
  the same, because the abort happens while the profile is opened, before the page loads.

What the app does about it:

- It builds the window against the first usable profile among `.shirone-webview2/` (workspace),
  `~/.shirone-studio/webview2`, and `%TEMP%/shirone-studio-webview2`. Under `DSH_SHELL` the
  workspace directory is tried first, so `pnpm tauri dev` works with no extra configuration.
- `SHIRONE_WEBVIEW_DATA_DIR=<dir>` pins a single directory and disables the fallback;
  `SHIRONE_WEBVIEW_DATA_DIR=default` uses Tauri's own app data folder.
- If every candidate fails it prints each attempt and the failing HRESULT, shows a native dialog
  when there is no console to print to, and exits with code `4` instead of panicking with `101`.

Outside a sandbox any location works, for example
`set SHIRONE_WEBVIEW_DATA_DIR=%LOCALAPPDATA%\shirone-studio\webview2`.

## AI disclosure

**This repository is an AI-generated project.**

- **Scope.** Source code, tests, documentation, commit messages and release notes were all produced
  by AI coding agents. The human role is to state requirements, review results, point out what is
  wrong, and decide what ships.
- **Process.** It was not generated in one shot: it grew through many review rounds, where the
  human described a problem or expectation and the agent located the cause, changed the code,
  added tests, committed and pushed.
- **Caveat.** AI-generated code confidently ships plausible mistakes: missed edge cases,
  hallucinated APIs, and paths that were reasoned about but never exercised. Review it yourself
  before relying on it, especially anywhere that writes data (saving, Git operations, the file
  system).
- **Not a reference.** Please do not treat this repository as an example of human engineering
  practice, team workflow or code review culture.
- **Feedback.** Issues and pull requests are welcome; fixes may be written by an agent, but the
  judgement and acceptance remain human.

## License

MIT — see [LICENSE](LICENSE). The project is AI-generated; the license covers the generated code as
any other source.

