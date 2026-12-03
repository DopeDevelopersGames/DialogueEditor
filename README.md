# Ten Paces Dialogue Desk

A single web page for writing and checking dialogue scripts for the Ten Paces game.
You paste or type a script, the page checks it for mistakes, and you can preview the scene before it goes into Unity.

## Quick start: in the game project (local mode)

The game repo carries the editor at `Tools/DialogueEditor/`. It opens the project's dialogue files in `Assets/Resources/Dialogue/` and saves to them directly (Ctrl+S or **Save**). No install needed.

**Windows**
1. `git pull`, with the editor closed: a running exe is locked and the pull fails if it updates the exe.
2. Double-click `Tools/DialogueEditor/DialogueEditor.exe`. A console window opens and the editor opens in the browser.
3. The first time only, SmartScreen blocks the unsigned exe: **More info → Run anyway**.
4. To stop it, close the console window.

**Linux**
1. `git pull`.
2. From the project folder, run `./Tools/DialogueEditor/DialogueEditor` (or double-click it, if the file manager allows that). The editor opens in the browser.
3. To stop it, press Ctrl+C in that terminal.

If the browser tab gets closed, the editor keeps running. Reopen http://localhost:5170, or start it again.
It finds the project by walking up from its own folder; `--project <path>` and `--port <n>` override.

## Quick start: hosted copy

1. Open `dialogue-editor.html` in a browser (double-click it), or use the hosted copy at https://dopedevelopersgames.github.io/DialogueEditor/. No install needed.
2. Write a script in the left pane, or press **Load example** to see one.
3. Fix anything listed in the **Issues** tab, then press **Play scene** to preview it.
4. Press **Download .txt** and put the file in the game at `Assets/Resources/Dialogue/`.

Here your work is saved automatically in the browser. It is only on this computer and this browser.

## What you can do

| I want to... | Use |
|---|---|
| Look up how to write something | **Manual**: every rule of the script format, each with an example to play or copy |
| Turn a Google Doc or Word draft into a script | **Import Google Doc**. Paste, review the notes, press **Replace script** |
| Open or save a script file | **Open .txt** / **Download .txt** |
| Undo a mistake, including an import | **Ctrl+Z** |
| Check my script for errors | **Issues** tab (click an issue to jump to its line) |
| See the story shape | **Outline** tab |
| Try the scene as a player | **Play scene** |

### Importing a draft

The importer guesses the script format from plain writing, for example `Sheriff: Get out.` or `1. Fight him -> fight`.
Anything it is unsure about is listed under the preview, with its line number. Click one to find it.
Lines it can't understand are kept as `// ?? text` so nothing is lost. Search for `??` and fix them by hand.
Nothing changes in your script until you press **Replace script**.

## The script format in one minute

```
# opening                       a scene section ("node")
SHERIFF: Hold it right there.   who speaks, then what they say
{PLAYER}: Easy now.             the player's line
~ He's bluffing.                the player thinking (a subtitle, no bubble)
@move SHERIFF to center         walk to a mark in the scene; the next line waits
@enter SHERIFF from right to center   start off screen and walk in
@exit SHERIFF to right          walk off screen on that side
@face SHERIFF left              turn at once
@pose SHERIFF bark flash        a pose from their sprite sheet; "flash" makes it brief
@wait 0.5                       hide the line on screen and wait before the next one
> "Back off" -> fight           a choice the player can pick, jumping to "fight"
-> END                          finish the conversation
// a note to yourself           ignored by the game
```

Add `&` at the end of a `@move`, `@enter` or `@exit` to carry on while they walk. `home` is everyone's starting spot.

The full rules are in the game project's `Docs/dialogue-system-spec.md` and `Docs/in-scene-dialogue-spec.md` (thoughts and staging). Those documents are the authority, and this tool follows them.

## How it works (for developers)

```
dialogue-editor.html   the page: layout, styling, buttons, preview stage, saving to the browser
index.html             forwards GitHub Pages' root URL to dialogue-editor.html
.nojekyll              tells GitHub Pages to serve files as-is
dialogue-core.js       the logic: parser, validator, converter. No page code, so it can be tested
dialogue-manual.js     the Manual: entries and examples, as data
server.js              local mode: serves the page and owns all disk access (Node built-ins only)
sea-config.json        what goes into the packaged binary
scripts/build.js       packages the binary for the current OS into dist/
.github/workflows/     release.yml builds both binaries on a v* tag
tests/                 automated tests (Node's built-in test runner)
  converter.test.js    "this pasted text must become this script" cases
  parser.test.js       parser and validator checks
  manual.test.js       every Manual example plays cleanly; every "mistake" shows exactly one check
  fixtures/            sample scripts; real_*.txt are copies of the game's own scripts
```

- **Parser** reads a script into nodes, each with an ordered list of steps (lines, thoughts and staging), and choices. It copies the game's C# parser (`DialogueParser.cs`). If the two disagree, the C# one is right.
- **Validator** finds problems such as a jump to a missing node, or an unknown speaker.
- **Converter** is a chain of simple rules, tried in order, for each line. Lines it can't place become `// ?? ...` comments.
- **Why a plain script and not a module?** Browsers block modules when a page is opened as a file, and we want double-click-to-open.

### Running the tests

You need [Node.js](https://nodejs.org) (no other install).

```
npm test
```

`npm start` runs the local server from source. `npm run build` packages it into `dist/` for the current OS (needs Node 20 or later; Node 25.5+ uses the built-in `--build-sea`, older ones fetch `postject` through `npx`).

### Releasing

1. Push the change and tag it, e.g. `git tag v1.3 && git push origin v1.3`. The Release workflow tests, builds `DialogueEditor.exe` on a Windows runner and `DialogueEditor` on a Linux runner, and attaches both to the release for that tag.
2. In the game repo, run `Tools/update-dialogue-editor.ps1` (PowerShell, also `pwsh` on Linux). It downloads the latest release's binaries into `Tools/DialogueEditor/`.
3. Commit and push there, as the script reminds you.

A change to the script format in the game's `DialogueParser.cs` needs a matching editor release in the same change. Otherwise the editor shows false errors or misses real ones.

### Changing things safely

- **A converter bug:** add a case to `CASES` in `tests/converter.test.js` first, watch it fail, then fix `dialogue-core.js`.
- **A grammar change:** change the game's spec and C# parser first, then mirror it in `dialogue-core.js` and add a parser test. Then update its Manual entry in `dialogue-manual.js` and the Syntax tab.
- **Comments:** keep them short, two lines at most.
- **Don't edit the TenPaces project from here.** Local mode writes only dialogue files, plus the references a rename rewrites (the game's `Docs/dialogue-editor-local-spec.md` §5).
- **One change at a time**, each with passing tests, then a savepoint tag.

### Going back

Each finished piece has a git tag. To return to one (this discards later changes):

```
git reset --hard savepoint-piece2
```

To only look at an old state, use `git checkout savepoint-piece2`, then `git checkout master` to come back.

## Known limits

- Never tested with the real browser file dialogs or the real Unity project import. Check both once.
- The `(tag)` suffix after a choice (e.g. `> "Sorry"(feel sorry) -> a`) is kept as written but the game doesn't support it yet.
- The speaker list and perk names are built into the tool. Loading them from the game is planned.
- The Stage is a stand-in for the scene. It gives every named speaker a body; in the game, a speaker with no body in the scene speaks in a subtitle instead. Only `left`, `center` and `right` are known marks, and other marks get made-up positions. Poses show as names, because the tool can't see sprite sheets.
- The page has no `<!doctype>`, so browsers run it in compatibility mode. Fixing it may shift the layout, so it is deferred.
- The hosted copy keeps everything in one browser's storage: one script at a time, no sync.
- The binaries are unsigned, so Windows SmartScreen warns on first run.

## Progress log

Newest first. Add an entry for every change: what changed, and why.

| Date | Tag | Change | Why |
|---|---|---|---|
| 2026-12-03 | | Local mode packaging: `sea-config.json`, `scripts/build.js`, and a Release workflow that builds Windows and Linux binaries on a `v*` tag. Quick start leads with local mode. | The game repo ships the editor as one binary per OS, with no Node on the designer's machine |
| 2026-11-29 | | `@wait SECONDS`: parser, checks, converter, toolbar, Syntax tab, Manual, Stage. It hides the line on screen and holds before the next step; presses are ignored meanwhile. | The game gained `@wait` |
| 2026-11-22 | | `@exit NAME to left\|right`: parser, checks, toolbar, Syntax tab, Manual, Stage. A `[pause]` at the end of a line now holds before the next step. The preview wraps between words, not inside them. | The game gained `@exit`; a trailing pause was skipped, so a walk after it started at once; words split across lines |
| 2026-11-22 | `savepoint-manual` | The Guide becomes a Manual: one scrolling reference, grouped by topic, each entry giving its forms, rules and examples. Contents follow the scroll. No longer opens by itself. | Writers wanted a reference to look things up in, not a step-by-step tutorial |
| 2026-11-22 | `savepoint-guide` | A Guide: 17 short lessons over the script pane, each example playable on the Stage (without touching the script) or copyable into it. Opens by itself on a first visit. | Writers learn the format by trying it, not from a reference table |
| 2026-11-22 | `savepoint-in-scene` | `~` thoughts and `@move` / `@enter` / `@face` / `@pose` staging: parser, checks, highlighting, toolbar, Syntax tab. The Stage is now a small scene with bodies, bubbles, subtitles and walks. The Cast list loses its side. | The game replaced portraits with in-scene dialogue |
| 2026-11-04 | | `index.html` redirect and `.nojekyll` | GitHub Pages showed the README instead of the editor |
| 2026-10-27 | `savepoint-piece3` | Open / Download `.txt`; quoted speech no longer keeps a trailing comma | Avoid copy-paste; `"Move," he said.` gave `Move,` |
| 2026-10-27 | `savepoint-piece2` | Import dialog shows a live preview and a notes list | Writers can review guesses before replacing their script |
| 2026-10-27 | `savepoint-piece1` | Converter reports lines it had to guess | Silent guesses hide mistakes |
| 2026-10-27 | (first commit) | Logic split into `dialogue-core.js`; tests added | Make the converter testable |

### Planned

- **Piece 4:** load the speaker list from the game's catalogue file (read-only).
- **Piece 5:** several scripts at once, saved more safely.
- **Open question:** what the `(tag)` choice suffix should mean.
