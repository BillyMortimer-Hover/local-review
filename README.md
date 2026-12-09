<div align="center">

# local-review

**Review your coding agent's branch before you push it, and hand the feedback back as clean markdown.**

[![Release](https://img.shields.io/github/v/release/rosenbjerg/local-review?sort=semver)](https://github.com/rosenbjerg/local-review/releases/latest)
[![CI](https://github.com/rosenbjerg/local-review/actions/workflows/ci.yml/badge.svg)](https://github.com/rosenbjerg/local-review/actions/workflows/ci.yml)
[![Go](https://img.shields.io/github/go-mod/go-version/rosenbjerg/local-review)](go.mod)
[![License: GPL v3](https://img.shields.io/github/license/rosenbjerg/local-review)](LICENSE)

</div>

Made for reading what a coding agent wrote before it goes anywhere. Point it at a
folder of git repos, pick the agent's branch, and review it like a pull request:
comment on lines, flag bugs, ask questions. Then hand the whole review back to the
agent as one markdown document, each point with its file, lines, snippet and note.
The agent replies through the local API, and its answers show up live beside your
comments.

One binary: Go backend with the React frontend embedded. Nothing to install but `git`.

<p align="center">
  <img src="docs/screenshot.png" alt="local-review reviewing a branch diff: file tree with reviewed checkboxes on the left, a syntax-highlighted diff in the center, and the comments panel on the right" width="900">
</p>

## Highlights

- **Branch-scoped diff.** Diffs against the merge-base with your trunk, so you only
  see what the branch adds. Narrow it to one commit onwards, or compare against your
  working tree or index instead.
- **Commit by commit.** The branch's commits are listed above the file tree: pick one
  to review just its own changes (`,` / `.` step newer / older), or **All changes** for
  the whole branch. A comment left on a commit follows its lines onto the branch head.
- **Comment anywhere.** Any line or dragged range, changed or not, even in files the
  branch never touched. Threads with replies, a type per comment (general, bug,
  suggestion, question, nit), `#id` cross-references, and a summary that leads the export.
- **Anchors that follow the code.** Comments capture the code they point at and
  follow it as the branch moves, renames included, badged when it *moved* or went
  *outdated*.
- **A comments pane that keeps score.** Every thread in one list, sorted by file, age
  or activity, filtered by status, type or author, and searchable. Threads where the
  agent had the last word are marked *awaiting you*.
- **Reviewed-file tracking.** Tick off a file or a whole folder. A file un-ticks
  itself if it changes after you read it.
- **Agent handoff, both ways.** Hand an agent the review to address, or send one to
  review the branch and file its findings next to yours. See
  [Working with an agent](#working-with-an-agent).
- **Live.** Every tab follows along, edits and commits made outside the UI are picked
  up, and the tab title counts what an agent said while you were away.
- **A proper diff viewer.** Word-level diffs, ~235 highlighted languages (map any extension
  or file name to one, per repo or everywhere, or with `linguist-language` in
  `.gitattributes`), light and dark editor color themes with the code and interface fonts
  set to your taste, expandable context between hunks, rendered markdown and mermaid, image previews, generated files
  (lockfiles, `dist/`, snapshots) folded shut so they stop drowning the real changes, and
  lazy rendering so a huge branch stays responsive.
- **Open in your editor.** Hover a line and click the icon at the diff's right edge to
  open the file at that line in VS Code, for its linting, go-to-definition and the rest, in
  the window you already have open. A line read on a commit or another branch is mapped
  onto the copy on disk first.
- **Keyboard-driven.** `j`/`k` between files, `n`/`p` between comments, `v` to mark
  reviewed and jump to the next unread, `/` to search files, `?` for the rest.

## Install

### With mise

[mise](https://mise.jdx.dev) picks the right binary from the GitHub releases:

```sh
mise use -g github:rosenbjerg/local-review
```

Or pin it in a project's `mise.toml`:

```toml
[tools]
"github:rosenbjerg/local-review" = "latest"
```

### Download a binary

Grab the latest from [Releases](https://github.com/rosenbjerg/local-review/releases/latest):

| Platform | Asset |
|----------|-------|
| macOS (Apple Silicon) | `local-review-darwin-arm64` |
| macOS (Intel) | `local-review-darwin-amd64` |
| Linux (x86-64) | `local-review-linux-amd64` |
| Linux (ARM64) | `local-review-linux-arm64` |
| Windows (x86-64) | `local-review-windows-amd64.exe` |

On macOS/Linux make it executable, and on macOS clear the download quarantine:

```sh
chmod +x local-review-darwin-arm64
xattr -d com.apple.quarantine local-review-darwin-arm64   # macOS only
```

### Build from source

Requires Go (see [`go.mod`](go.mod)) and [Bun](https://bun.com) 1.4+. The frontend
is embedded in the binary, so build it first:

```sh
bun install --cwd web
bun run --cwd web build
go build -o local-review .
```

`./start.sh [path]` does all three and starts the server; the path is a git repository
or a folder of them, defaulting to the current directory.

### Build with Docker

No Go or Bun on the machine? `docker/` holds the toolchain (the Go and Bun versions CI
uses) and two scripts around it; the source is bind-mounted, never copied in.

```sh
docker/build.sh            # the working tree as it is → build/dev/local-review
docker/build.sh release    # committed HEAD, through CI's checks → build/release/local-review
docker/run.sh go test ./internal/...   # any command inside the toolchain; no command opens a shell
```

The two builds are kept apart on purpose: `dev` is whatever is on disk mid-edit, while
`release` exports `HEAD` with `git archive`, runs the frontend and Go suites, and only then
swaps the binary in by rename, so a copy already running is left alone and a failed build
keeps the previous one. Caches live under `~/.cache/local-review-docker`.

`scripts/install.sh [--replace] [bin-dir]` then links the release build onto your PATH
(`~/.local/bin` by default) as two commands:

```sh
local-review -root ~/code -port 8080   # the binary itself
review ~/code/myproject                # local-review -root <path>; flags after the path pass through
```

Both are symlinks into `build/release` (the wrapper is copied there from
`scripts/review`), so the next `docker/build.sh release` is live with no reinstall, while
a `dev` build or a branch checkout never is. `--replace` deletes a real file already sitting
at either name (a downloaded release, say); without it the script refuses.

## Usage

```sh
local-review -root /path/to/repo                # one repository
local-review -root /path/to/folder-of-repos     # every repository in the folder
```

The repo picker also lists the checked-out submodules of each repository, at any depth, under the parent repository as `parent/path/to/submodule`. The repositories cloned directly inside a root repository are listed too, so one running instance covers the whole tree.

Opens `http://127.0.0.1:7777`. From there:

1. **Pick a branch** — and a repo first, if the root holds several. The base defaults
   to your trunk (a local `main`/`master`, else the remote's default) and the diff runs
   from its merge-base with the branch. Override it with any ref.
2. **Narrow the view, if you want.** **from** starts the diff at one of the branch's
   own commits, that commit included. **uncommitted** compares against your working
   tree instead, and unticking **unstaged** compares against the index. These are view
   options: comments and reviewed marks stay put as you switch.
   Or review it **commit by commit**: the **Commits** list above the file tree shows the
   branch's own commits, newest first. Pick one to see only that commit's changes against
   its parent; **All changes** goes back to the whole branch. A comment written on a
   commit is numbered in that commit's version of the file, shows on that commit, and
   appears on the whole-branch diff (and in the export) wherever its lines sit on head now,
   badged with the commit. Reviewed marks belong to the whole branch, so a commit view
   doesn't show them.
3. **Review, then export.** Click a line number or drag across a range to comment.
   The **+** above the file tree pulls in a file the branch didn't touch. **Export**
   previews the markdown, then copies or downloads it.

Press `?` for the keyboard shortcuts. If the file count disagrees with your git
client, hover it: the client is usually comparing against `HEAD` rather than the
merge-base.

State lives in SQLite under `~/.local-review/`, keyed by repo path, so one install
serves many repos and resumes each review where you left it. Draft reviews older than
`-retention-days` (default 30) are pruned at startup.

### Working with an agent

The export is plain markdown: your summary, then every open comment with its file
path, lines, captured snippet and note, grouped by file. Resolved threads are left
out. **Agent prompts** in the toolbar gives you a copyable prompt for each direction:

- **Address the review.** Points a coding agent at this review through the local API.
  It fetches the markdown itself and replies to comments by id, so when you add or
  change a comment the agent just re-fetches. No re-pasting.
- **Do a review.** Sends an agent to review the branch and file what it finds as
  comments. Pick a focus: *Correctness*, *Security*, *Design* or *Tests*. Each focus
  files under its own author, so its comments stay distinct from yours and from other
  passes, and the comments pane filters by author.

Both prompts are editable. **Save** keeps your version for that repo, for house rules
or the test command to run. The review-specific parts are placeholders filled in when
you copy, so a saved prompt works on the next review too. **Reset** restores the
built-in one.

Prefer pasting? **Export** can bundle reply instructions so a paste-only agent can
still post replies. Either way, replies appear live in the UI.

### Flags

| Flag | Default | Purpose |
|------|---------|---------|
| `-root` | `.` | A git repository, or a folder containing one or more of them |
| `-port` | `7777` | Listen port |
| `-data-dir` | `~/.local-review` | Directory for the SQLite DB |
| `-retention-days` | `30` | Prune draft reviews older than this on startup |
| `-no-open` | `false` | Don't auto-open the browser |
| `-editor` | | Command that opens a file at a line (`code`, or a path to it). By default `code` on `PATH`, then, under WSL, the Windows install of VS Code |
| `-editor-window` | `reuse` | Which VS Code window a line opens in: `reuse` a window already open (one whose folder holds the file, else the last used), or `project` to open the repository folder's own window |
| `-version` | | Print the version and exit |

## How it works

One Go binary serves the API and the embedded React app, reads git by shelling out to
the real `git`, and keeps review state in SQLite. The backend is the source of truth:
comment staleness and reviewed state are derived on every read, never trusted from a
stored flag. It listens on localhost only and refuses browser writes from other
origins, so a site you happen to visit can't drive the API. `curl` and your agent are
unaffected.

For a map of the codebase, see [CLAUDE.md](CLAUDE.md).

## Contributing

Run the Go server and the Vite dev server side by side. Vite proxies `/api` to `:7777`:

```sh
local-review -root /path/to/repo -no-open   # terminal 1
bun run --cwd web dev                       # terminal 2 → :5173
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the build order, checks and conventions.
To report a vulnerability, see [SECURITY.md](SECURITY.md) rather than opening a
public issue.

## License

[GPL-3.0](LICENSE) © Malte Rosenbjerg.
