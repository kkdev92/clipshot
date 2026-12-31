# Changelog

All notable changes to the ClipShot extension are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.13.1] - 2026-12-31

### Fixed

- On Linux and macOS, ClipShot says when the clipboard tool failed, did not answer
  in time or gave no data. It used to say that there is no image.
- On Linux, a clipboard tool is also found where the `which` command is not
  installed.
- On Windows, an image that a program copies as PNG data alone, without a bitmap,
  can be pasted into the terminal. ClipShot said that there is no image.
- An image can be saved into a folder whose name begins with two dots, such as
  `..drafts`. It was refused as a folder outside the workspace.
- A long file name that has no room left for the whole sequence number still
  leads to a free name. Saving failed there once about a hundred images had the
  name.
- An SVG file keeps its format when a long comment, such as a license, comes before
  the drawing. It was turned into PNG.
- **ClipShot: Find Unused Images** finds the images of a save directory that has more
  than `${documentRelativeDirName}` in the name of a folder, as in
  `shots/of-${documentRelativeDirName}`. It missed the ones of documents that are two
  folders down or more.
- When a paste of image files that are in the workspace already ends up on the
  clipboard, because you had left the document, the notification says so and names
  the keys to press. It said that the document was linked to them.

## [0.13.0] - 2026-12-26

**Every document gets a reference of its own kind, images go into the folders you
want, and what a paste leaves behind can be cleaned up.**

### Added

- References for AsciiDoc, reStructuredText, LaTeX and Typst, and the ones of
  Markdown in MDX, Quarto, R Markdown and VS Code's prompt and instruction files.
- `clipshot.insert.template`, for a text of your own. It can contain the path,
  the alternative text and the size of the image.
- In a reference that you have started, as in <code>![Overview]&#40;</code>, only the path is
  inserted. Text that is selected becomes the alternative text of the image that
  takes its place. And with `clipshot.insert.selectAlt`, the alternative text is
  selected after a paste, for you to type over it.
- Variables for the document in `clipshot.saveDirectory` and in
  `clipshot.fileName.pattern`. With `${documentRelativeDirName}/images`, an image
  goes into a folder next to the document. The names are those of
  `markdown.copyFiles.destination` in VS Code.
- `clipshot.terminal.saveDirectory`, a folder for what is pasted into the
  terminal. Screenshots for an AI tool can stay out of Git with it, while the
  images of your documents are in there.
- An **Undo** button in the notification for an image in a document. It takes the
  reference out and moves the image to the trash, also after you have typed
  something else.
- **ClipShot: Find Unused Images**, which lists the images that no file in the
  workspace mentions, and moves the ones you choose to the trash.
- **Paste Image** in the context menus of the terminal and of documents that have
  a syntax for images.
- `clipshot.output.webpLossless`, for WebP that keeps every pixel as it is, and
  `clipshot.output.pngPalette`, for PNG with 256 colors where that makes the file
  smaller.
- The presets `compact`, `standard` and `detail` in `clipshot.resize.preset`.
- Messages, commands and settings in Japanese, when that is the display language
  of VS Code.

### Changed

- The name on the Marketplace and in the Extensions view is **ClipShot - Paste
  Image**. The commands, the settings and the identifier, `kkdev92.clipshot`, keep
  theirs.
- Every setting can be set for a language and for a folder of the workspace.
- In a window without a folder, an image is saved next to the document it is
  pasted into. It used to be refused there.
- In a workspace with several folders, what is pasted into the terminal goes into
  the one that the shell is in. It used to go into the first one.
- `clipshot.limits.maxFileSizeMB` is about the file that is saved. A large image
  that is small enough after resizing and conversion used to be refused.
- The settings are in sections, with a description for each value.
- `THIRD_PARTY_LICENSES.md` lists every package that ClipShot comes with.
- Updated the bundled extension utilities.

### Fixed

- The path typed into the terminal starts from the folder that the shell is in,
  where VS Code knows it. It used to start from the workspace folder, and led
  nowhere once you had gone to another one.
- The numbers in the names of images that are pasted together no longer start
  again when a second ends in the middle of the paste.
- On Windows, ClipShot says when it could not read the clipboard, such as while
  another program has it open. It used to act as if there were no image.
- A paste into an editor waits some seconds for a program that has the clipboard
  open. It used to end with `Failed to process image`.
- A paste that VS Code is late with no longer goes into the document of the next
  one. That could leave a second copy of the image next to the document, with a
  reference of its own.
- Where the bundled `sharp` binary does not load, a JPEG image, and a PNG image
  of more than 16,384 pixels in width or height, are saved without their metadata
  as well. Pictures in other formats, such as WebP, are refused there, unless they
  are files.
- An alternative text or a file name with `|` in it no longer ends the cell of a
  table in Markdown.
- A link from a document on another drive works when there is a parenthesis in the
  path of the image.
- An image file that has been moved or deleted since it was copied is no longer
  linked to.
- A PNG image that its metadata turns is saved the right way up. It used to lie on
  its side, because the metadata is left out.
- A PNG image with 16 bits for each color keeps them. ClipShot reduced it to 8
  when it compressed the image again.
- ClipShot no longer removes `-clipshot.pasteImage` from
  `terminal.integrated.commandsToSkipShell` in your settings when a workspace has
  a list of its own, and leaves a value alone that is no list.
- The texts of the LGPL and the GPL, which apply to the image library that
  ClipShot comes with, are in the package. It only had links to them.

## [0.12.0] - 2026-12-26

**ClipShot works in a remote window: it takes the image from the clipboard of
your computer, and saves it into the workspace in the container, in WSL or on
the machine at the other end of SSH.**

### Added

- Pasting in a remote window: in an editor, in the terminal and in the other
  places. The image gets there over the connection VS Code has open. The path is
  the one on the remote machine, so an AI tool in the terminal there can open the
  file.

### Changed

- In a remote window, ClipShot runs on your own computer when it is installed
  there. It used to run on the remote machine, which has no access to your
  clipboard. Installed in the remote window alone, it still runs there: an image
  can be pasted into an editor then, and in other places ClipShot says what is
  missing.
- In a remote window, a save directory that is a symbolic link, or is inside one,
  is refused. An extension cannot find out where a link on the other machine
  leads.
- On Linux without a clipboard tool, the message says which package to install.

## [0.11.0] - 2026-12-24

**In an editor, VS Code hands the image over, so a paste no longer waits for a
clipboard tool. And with no image on the clipboard, the shortcut does what it
does in VS Code.**

**Breaking:** VS Code 1.147 or later is now required, up from 1.138. An image on
the clipboard reaches an extension only in the middle of a paste, and 1.147 is
the first version that lets an extension wait for the paste it asked for.
Installations on an older VS Code keep 0.10.x and stop receiving updates.

### Added

- Image files can be pasted into an editor, one or several at once, after copying
  them in the file manager or in VS Code's Explorer view. A file from outside the
  workspace is saved as it is, in its own format. One that is in the workspace
  already is not copied, and its path is inserted.
- Command-line AI tools in the terminal can attach the image. They look for the
  full path of one in what is pasted, and leave a path that is typed as text. So
  while VS Code recognizes such a tool in the terminal, ClipShot pastes the full
  path instead of typing the relative one. The new setting
  `clipshot.terminal.delivery` settles it on one of the two.
- ClipShot runs in the Agents window of VS Code, and saves into the folder of the
  session that is open. VS Code did not start it there before.

### Changed

- **Breaking:** `engines.vscode` raised from `^1.138.0` to `^1.147.0`.
- In an editor the image comes from VS Code's own paste. A clipboard tool, such as
  PowerShell on Windows, is started only for a paste in the terminal or in another
  place outside an editor, and only when there is no text on the clipboard.
- With no image on the clipboard, `Ctrl+Shift+V` opens the preview of a Markdown
  file, as it does without ClipShot. It used to paste the text. In the chat input
  and on a selected notebook cell, the shortcut is VS Code's own again. And
  `clipshot.enabled` gives it back everywhere when it is off.
- When the clipboard holds a picture and text, as it does for cells copied from a
  spreadsheet, a paste outside an editor takes the text.
- A PNG that is saved as PNG is written as it came, apart from its metadata,
  instead of being decoded and compressed a second time.
- The status bar says that a clipboard tool is running. It used to be a
  notification next to the one with the result.
- Updated the bundled extension utilities.

### Fixed

- An image pasted while the search box, the commit message or a web view had the
  focus was linked in the document behind it. Its path goes to the clipboard now,
  as the README describes.
- Several lines of text pasted into the terminal with the shortcut ran at once,
  all but the last. They go through the terminal's own paste now, which can ask
  first.
- An image pasted into a read-only editor was saved, but its path was nowhere to be
  found. It goes to the clipboard now.
- A link pasted into a notebook below the workspace root did not resolve. It is
  relative to the notebook now.
- Text could not be pasted with the shortcut in a window without a folder.
- A date or number token that is in `clipshot.fileName.pattern` twice is replaced
  both times.
- A `clipshot.output.webpQuality` outside 1 to 100 is clamped, like the other
  numbers. It made every paste fail.
- A photo that is resized or converted keeps the way up its metadata says it has.
- The page on the Marketplace showed the examples of a reference with a web address in
  front of the path. It shows them now as they are inserted.

## [0.10.3] - 2026-12-22

**Nothing in the path of a saved image runs in the terminal before you press
Enter, and a path in a notification is always text.**

A patch release: what is saved, where it is saved and what is inserted into a
document are unchanged.

### Security

- **A save directory that a repository sets can no longer run a line in the
  terminal.** ClipShot types the path of a saved image and leaves Enter to you.
  It took line breaks out of that path, but no other control character, and those
  can stand for Enter too: bash and zsh run the line on Ctrl+O, and a terminal on
  Windows reads the Enter key in an escape sequence that the name of a folder can
  hold. A workspace you trusted could set `clipshot.saveDirectory` so that the line
  ran as soon as you pasted an image into the terminal. All control characters are
  taken out now.
- A save directory written as a link, <code>[text]&#40;target)</code>, is shown as text in
  ClipShot's notifications. On Linux and macOS, where a folder can have such a
  name, VS Code drew it as a link, and one to a `command:` ran that command when
  you clicked it.

## [0.10.2] - 2026-12-14

### Changed

- Updated the bundled image processor and shared extension utilities. Paste commands,
  settings and the minimum VS Code version (1.138.0) stay the same.

## [0.10.1] - 2026-11-10

**On Windows, a paste waits less for PowerShell, the first paste in a window
most of all.**

A patch release: what is saved, where it is saved and what is inserted are
unchanged.

### Changed

- On Windows, a paste starts PowerShell once, and starts it sooner. The
  clipboard is read by Windows PowerShell, started directly. PowerShell 7 used
  to be preferred when it was installed, although it takes longer to start;
  the command went through `cmd.exe`; and the first paste in each window
  started a PowerShell an extra time only to check that one runs. With
  PowerShell 7 installed, the read took a third to a half less time on the two
  machines it was measured on. PowerShell 7 is still used when Windows
  PowerShell cannot be started or fails. macOS and Linux are unchanged.

## [0.10.0] - 2026-10-17

**A paste never replaces an image that is already saved, and an image pasted
into a document below the workspace root now shows.**

A minor release, because what is inserted changes for some documents: Markdown
and HTML references are relative to the document they are pasted into, so a
document in a subfolder gets `../.clipshot/…` where it used to get a
`./.clipshot/…` that did not resolve. A document at the workspace root, and a
terminal, get the same text as before.

### Fixed

- Saving never replaces an image that is already there. When the name is
  taken, `${seq3}` moves on to the next free number, a pattern without it gets
  `_1`, `_2`, … before the extension, and the path inserted is the name
  actually saved. The new image used to be renamed over the old one: the
  sequence number starts again at 1 every second, so with a pattern without
  `${ss}`, such as `notes_${seq3}`, each paste in a later second replaced the
  image before it. Two windows saving in the same second could do the same with
  the default pattern.
- A file name longer than the limit is shortened by its length in bytes, and
  never in the middle of a character. The limit counted UTF-16 units, so a long
  name in a non-Latin script could exceed what Linux and macOS file systems
  allow, and a cut through an emoji left half of it in the name.
- `clipshot.fileName.sequenceDigits` sets the width of `${seq3}`, as the
  settings describe. The value was read and checked but never used, so the
  number always had three digits.
- When the bundled `sharp` binary cannot load, the image is saved as the PNG or
  JPEG the clipboard gave, with the matching extension. The clipboard's bytes
  used to be saved under the extension of `clipshot.output.format` whatever
  they were, so a PNG could be named `.jpeg` or `.webp`.
- In a multi-root workspace, the image is saved in the folder that holds the
  file you paste into. It always went into the first folder, so a path inserted
  into a file of another folder did not lead to it. A terminal paste still uses
  the first folder.
- Markdown and HTML references are relative to the file they are pasted into.
  They were relative to the workspace root, so an image pasted into a file in a
  subfolder, such as `docs/guide.md`, did not show. A file at the workspace
  root gets the same reference as before, and the bare path is unchanged.
- A space, a parenthesis, `#`, `%` or `?` in a Markdown or HTML path is
  percent-encoded, and the alt text is escaped for Markdown or HTML. A save
  directory such as `my shots` produced Markdown that did not render as an
  image, and a `"` in `clipshot.insert.altLiteral` ended the HTML attribute.
- With a terminal focused, the path goes to the terminal the shortcut was
  pressed in. Switching to another terminal while the image was being read
  sent the path there. When that terminal is no longer the active one or has
  exited, the path now goes to the clipboard — as it does when the terminal
  cannot take the text, which used to fail the paste after the image was saved.
- On Linux, `xclip` or `wl-clipboard` installed after a paste that found
  neither is picked up by the next paste. Until the window was reloaded, every
  paste reported the clipboard as unavailable.

## [0.9.2] - 2026-10-04

### Changed

- sharp, which converts and resizes the pasted image, 0.35.4 → 0.35.5. It ships
  libvips 8.18.7, up from 8.18.6, with newer builds of the libraries libvips
  uses.
- `@kkdev92/vscode-ext-kit` `^7.0.0` → `^7.1.0`. Its log filter and its check
  for relative paths replace ClipShot's own.
- ClipShot no longer sets the `clipshot.enabled` context key. Nothing in
  ClipShot read it; a keybinding of your own can test the setting as
  `config.clipshot.enabled`.
- A save directory starting with a drive letter, such as `C:images`, or with a
  backslash is now reported in the log as not relative on every platform, as
  one starting with `/` is. Where images are saved is unchanged.

## [0.9.1] - 2026-09-28

### Changed

- Releases are published without a stored token. The release workflow signs in
  to Microsoft Entra ID with the OIDC token GitHub Actions issues to the job,
  and `vsce publish --azure-credential` publishes with that sign-in instead of
  the personal access token it used before. The packages are built with
  `@vscode/vsce` 4.0.0, up from 3.9.2.

### Fixed

- The check that keeps saved images inside the workspace now follows links in
  the part of the path that already exists when the folders below it do not
  exist yet. A save directory whose existing part was a link leading out of the
  workspace, followed by folders still to be created, passed the check, so the
  folders and the image were created on the far side of the link. The same gap
  refused new nested folders in a workspace opened through a link.

## [0.9.0] - 2026-09-18

**Breaking: VS Code 1.138 or later is now required**, up from 1.137, in step with
`@types/vscode` moving to `~1.138.0`. The two have to move together — `vsce`
refuses to package an extension whose `@types/vscode` outruns its
`engines.vscode`, and raising only the types would let code compile against an
API the declared floor does not have.

The floor is inherited: `@kkdev92/vscode-ext-kit` 7.0.0 raised its own
`engines.vscode` to `^1.138.0`, and every extension built on it declares at least
the same. Nothing this extension does changed — no command, setting, view or
behaviour is different from 0.8.x. Installations on an older VS Code keep 0.8.x
and stop receiving updates.

### Changed

- **Breaking:** `engines.vscode` raised from `^1.137.0` to `^1.138.0`, with
  `@types/vscode` at `~1.138.0` to match.
- `@kkdev92/vscode-ext-kit` `^6.0.0` → `^7.0.0`. The only change in that major is
  the VS Code floor; the API it exposes is byte-for-byte what 6.1.0 exposed.

## [0.8.0] - 2026-09-16

**With a terminal focused, `Ctrl+Shift+V` now types the path into the terminal.**
It used to insert the path into an editor instead — one that might be scrolled
out of sight, or hidden entirely behind a maximised panel.

0.6.0 made the shortcut reach ClipShot while a terminal has focus. What it did
not do was tell ClipShot where that focus was. The path went to
`window.activeTextEditor`, and the name is misleading: the VS Code API defines
it as the editor that has focus *or, when none does, the one that changed input
most recently*. A terminal taking focus does not clear it. Neither does
maximising the panel — `visibleTextEditors` does not even drop to zero. So the
editor was always there, `editor.edit()` always succeeded, and the clipboard
fallback the README described could never run.

There is no VS Code API that answers "does the terminal have focus?"; the
request for one was closed as not planned. The one mechanism that knows is the
keybinding's own `when` clause, so ClipShot now contributes a second
`Ctrl+Shift+V` binding gated on `terminalFocus` that tells the command where it
was pressed. The command id is unchanged, so the
`terminal.integrated.commandsToSkipShell` entry ClipShot wrote once in 0.6.0
still covers it — no settings are touched a second time.

Nothing is executed. The path is sent without a newline, so it is typed and
waits for you.

Reported by [@gitfool](https://github.com/gitfool) in
[#69](https://github.com/kkdev92/clipshot/issues/69), with the reproduction and
the `activeTextEditor` analysis that made the rest of it quick to find.

### Fixed

- **The path goes to the focused terminal, not to a background editor.**
- **The clipboard fallback works.** It used to try
  `editor.action.clipboardPasteAction` and treat "did not throw" as "pasted" —
  but that command resolves whether or not anything handled it, so the fallback
  always reported success, never reached the terminal paste behind it, and
  never showed the "press `Ctrl+V`" hint it exists to show.
- **`clipshot.insert.format: auto` no longer reads a hidden editor's file
  type.** With a Markdown file open behind the terminal, a terminal paste could
  produce <code>![alt]&#40;path)</code>. In a terminal `auto` now means the bare path, which is
  what a shell can use. An explicit `markdown` or `html` is still honoured.

### Added

- **`clipshot.terminal.target`** (default `terminal`). Set it to `clipboard` to
  keep ClipShot from writing into whatever is running in your terminal; the path
  is copied for you to paste instead.
- **Paths containing a space are quoted** when sent to a terminal.

### Changed

- **A path that reaches the clipboard is no longer pasted for you.** The
  previous attempt could not tell whether it had worked, and on desktop it
  reached Electron's native paste — firing at whatever had focus, after
  overwriting the image you had just copied. The path is placed on the clipboard
  and the notification says so, which is what the README always promised.

## [0.7.0] - 2026-09-14

**Breaking: VS Code 1.137 or later is now required**, up from 1.136, in step with
`@types/vscode` moving to `~1.137.0`. The two have to move together — `vsce`
refuses to package an extension whose `@types/vscode` outruns its
`engines.vscode`, and raising only the types would let code compile against an
API the declared floor does not have.

The floor is inherited: `@kkdev92/vscode-ext-kit` 6.0.0 raised its own
`engines.vscode` to `^1.137.0`, and every extension built on it declares at least
the same. Nothing this extension does changed — no command, setting, view or
behaviour is different from 0.6.x. Installations on an older VS Code keep 0.6.x
and stop receiving updates.

### Changed

- **Breaking:** `engines.vscode` raised from `^1.136.0` to `^1.137.0`, with
  `@types/vscode` at `~1.137.0` to match.
- `@kkdev92/vscode-ext-kit` `^5.0.0` → `^6.0.0`. The only change in that major is
  the VS Code floor; the API it exposes is byte-for-byte what 5.0.0 exposed.

## [0.6.0] - 2026-09-14

**`Ctrl+Shift+V` works in the integrated terminal again.** It had started doing
nothing there — no error, no notification, no log entry — while continuing to
work in every editor.

A key press in the integrated terminal belongs to the program running in it.
VS Code intercepts it only when the command it resolves to is listed in
`terminal.integrated.commandsToSkipShell`, and `clipshot.pasteImage` was not on
that list. For a long time it did not need to be: the terminal had no meaning for
`Ctrl+Shift+V`, so the key press fell through to VS Code's keyboard shortcut
system and the paste ran.

The kitty keyboard protocol changes that. VS Code's terminal supports it and
leaves it dormant until a program running in the terminal asks for it, and an
increasing number of terminal-based tools now ask. Once it is enabled the
terminal reports `ctrl+shift+letter` combinations itself rather than letting them
through, so the key press stops before any extension sees it — and whether the
shortcut worked came down to which program the terminal happened to be running.

ClipShot now registers the command itself, so the shortcut no longer depends on
that.

### Fixed

- **`Ctrl+Shift+V` reaches ClipShot while the integrated terminal has focus**,
  whatever is running in it.

### Added

- **`clipshot.pasteImage` is registered with
  `terminal.integrated.commandsToSkipShell` on activation.** The entry is
  appended to your User settings once, and ClipShot says so when it does. Your
  existing entries are preserved, nothing is ever removed, and an explicit
  `-clipshot.pasteImage` is honoured as the opt-out it is.
- **`clipshot.terminal.registerShortcut`** (default `true`) turns that off, for
  anyone who would rather manage the list themselves.
- **`ClipShot: Enable Shortcut in Integrated Terminal`**, a command that performs
  the same registration on request and reports what it found.

## [0.5.0] - 2026-09-07

**Breaking: VS Code 1.136 or later is now required**, up from 1.134, in step with
`@types/vscode` moving to `~1.136.0`. The two have to move together — `vsce`
refuses to package an extension whose `@types/vscode` outruns its
`engines.vscode`, and raising only the types would let code compile against an
API the declared floor does not have.

The floor is inherited: `@kkdev92/vscode-ext-kit` 5.0.0 raised its own
`engines.vscode` to `^1.136.0`, and every extension built on it declares at least
the same. Nothing this extension does changed — pasting, saving and the image
handling behave exactly as in 0.4.x. Installations on an older VS Code keep
0.4.x and stop receiving updates.

### Changed

- **Breaking:** `engines.vscode` raised from `^1.134.0` to `^1.136.0`, with
  `@types/vscode` at `~1.136.0` to match.
- `@kkdev92/vscode-ext-kit` `^4.1.0` → `^5.0.0`. The only change in that major is
  the VS Code floor; the API it exposes is byte-for-byte what 4.1.1 exposed.

### Fixed

- **The Marketplace version badge could render as a broken image.** The host
  serving it, `vsmarketplacebadges.dev`, returns HTTP 500 intermittently. The
  badge now comes from `badgen.net` and reports the same version.

## [0.4.1] - 2026-08-31

### Changed

- `@kkdev92/vscode-ext-kit` `^4.0.0` → `^4.1.0`. The framework's 4.1 is about
  introspection and tooling; its API is additive and the VS Code floor is
  unchanged, so nothing in this extension's source moves.

  **The bundle grows by 6,361 bytes (253,990 → 260,351), and the growth is
  accounted for.** Built against both kit versions and compared: all of it is
  framework runtime this extension links — a preflight failure reported as
  data, a shutdown timeout that names what was holding it, `inspect()` on both
  scope kinds, and `defineExtension` refusing a second activation after
  deactivation. Nothing reached only through a test or the command line enters
  the bundle.

  That last change is the framework documenting how a real extension host
  behaves — one activation per session — and this repository's activation
  suite was the counterexample: it activated the same `defineExtension` result
  in every test. Each test now gets a fresh module instance
  (`vi.resetModules()` and dynamic imports), which is "one session per test"
  rather than a weakened assertion. The suite's sixteen tests are otherwise
  unchanged.

  The kit's new command line reads the built bundle directly: `plan --check`
  reports the compiled plan sound, and `manifest` reports package.json and the
  plan agreeing on 1 command and 17 settings.

- `@kkdev92/vscode-ext-kit` `^3.0.0` → `^4.0.0`. The framework raised its own
  `engines.vscode` to `^1.134.0`, which this extension already declares, so the
  two now agree instead of the extension quietly requiring more than the library
  it is built on.

  **The bundle is byte-identical.** Built both ways and compared: the esbuild
  output is the same file down to the byte. The published 3.0.0 and 4.0.0
  packages differ only in `testing/fakes/fake-filewatcher`, which reaches
  callers through the `./testing` subpath and never enters a bundle, and all
  105 `.d.ts` are identical, so there is no API change either.

### Fixed

- **The Marketplace filed this extension under Formatters and Snippets.** It
  contributes neither: the manifest is one command, one keybinding and
  seventeen settings, with no formatting provider and no snippets anywhere in
  it. Browsing either category turned up an image paster. The categories are
  now `AI` and `Other`.

## [0.4.0] - 2026-08-29

### Changed

- **Breaking: VS Code 1.134 or later is now required**, up from 1.125, in step
  with `@types/vscode` moving to `~1.134.0`. The two have to move together —
  `vsce` refuses to package an extension whose `@types/vscode` is newer than its
  `engines.vscode`, which is what the grouped dependency update ran into:
  `@types/vscode ~1.134.0 greater than engines.vscode ^1.125.0`. All six
  per-target builds failed on it. The rule is right, because types above the
  floor let code compile against an API the declared minimum does not have.

  DefinitelyTyped had been stuck at 1.125.0 for months against a stable line
  already past 1.131; it has now caught up to 1.134.0, one release behind the
  current 1.135.

- **The cross-architecture `sharp` binary is taken from the lockfile**, tarball
  and sha512 alike, rather than resolved by version at build time. `linux-arm64`
  and `win32-arm64` need a binary npm will not install on the build host, and
  this is the workflow that publishes — so a hash that does not match now fails
  the build.

- Dev dependencies: `vitest` and `@vitest/coverage-v8` 4.1.10 → 4.1.11, `eslint`
  9.39.2 → 10.9.1 (with `@eslint/js`), `typescript-eslint` 8.66.0 → 8.68.0,
  `mocha` 11.7.5 → 12.0.0-rc.6. `lint` also fails on warnings now.

### Fixed

- **An undocumented environment override is gone.** `CLAUDE_IMG_EXECUTION_POLICY`
  was read and interpolated, unquoted, into the command line that launches
  PowerShell, so a value carrying a shell metacharacter would have run alongside
  it. **This was not remotely exploitable** — setting it means already being able
  to run code as the user — so it is listed as what it was: scaffold residue from
  the first commit, named after something unrelated, with no setting, no
  documentation and no caller. Its only real effect was an unrecorded way to
  lower PowerShell's execution policy. The read is deleted rather than validated,
  and `RemoteSigned` is now a named constant.

- **The paste command no longer stays open until you close its notification.**
  VS Code resolves a notification's promise when the toast is *dismissed*, not
  when it appears, and the command was waiting on that. Nothing looked wrong if
  you pressed the keybinding — but anything invoking `clipshot.pasteImage`
  programmatically, a `runCommands` sequence or another extension, waited on you
  to click. The message itself is unchanged.

## [0.3.2] - 2026-08-09

### Security

- **Updated `sharp` to 0.35.3**, closing GHSA-f88m-g3jw-g9cj — four libvips
  CVEs (2026-33327, -33328, -35590, -35591) that affect every version below
  0.35.0. `sharp` is the only runtime dependency this extension packages, and it
  processes exactly the untrusted input the extension exists to handle: whatever
  image you have on the clipboard. Nothing about the extension's behaviour
  changes.

  The floor is 0.35.3 rather than the patched 0.35.0 because that release ships
  a broken `exports` map that hides its own type declarations from modern
  TypeScript resolution; upstream fixed it in 0.35.1.

## [0.3.1] - 2026-08-08

A packaging release. Nothing in the extension behaves differently — the reason
to publish it is that the Marketplace page renders the README from the published
VSIX, and 0.3.0's was wrong in a way only a reader could see.

### Fixed

- **The Marketplace badge said "retired badge".** shields.io retired the
  `visual-studio-marketplace/v` endpoint. The badge row now matches the other
  extensions in this account, which had already moved.

### Changed

- **TypeScript 5.9 to 6.0.3**, the newest of that line — 7.0.2 is npm's `latest`
  but `typescript-eslint` still caps below 6.1, so 6.0 is the ceiling for
  anything that type-aware-lints. `moduleResolution` moved off the deprecated
  `node10` to `bundler` at the same time, which is the pairing this build
  actually has: esbuild resolves and emits.
- **`tsc` no longer emits.** `compile` is a type check everywhere it is used,
  but it was writing into `dist/` — the directory esbuild writes the bundle to —
  so running it after a build replaced `dist/extension.js` with an unbundled
  copy of one source file.

## [0.3.0] - 2026-08-08

Rebuilt on `@kkdev92/vscode-ext-kit` 3.x. What changed is how the extension
starts and stops, not what it does — every command behaves as it did, and
clipboard access, image processing and path safety were not touched.

### Breaking

- **VS Code 1.125 or later is now required**, up from 1.96. The framework's
  minimum cascades here. Installations on older versions keep 0.2.0 and stop
  receiving updates.
- **`clipshot.logLevel` is a floor again, not the only filter.** 0.2.0 made it
  authoritative on purpose, by choosing a plain output channel. The channel is
  now a `LogOutputChannel`, and VS Code decides what one of those shows — an
  extension cannot raise its own channel's level, so the setting can make the
  log quieter but can no longer turn on output VS Code is already dropping.

  To see `debug` messages, set the level with _Developer: Set Log Level_ and
  pick **ClipShot**. That is a per-channel level, and it persists across
  restarts — set it once when you are chasing something and it stays until you
  change it, without touching the global level or your settings file. In
  exchange the channel gains per-level colouring and the panel's own filter.
  `clipshot.logLevel` is kept because `silent` and "warnings only" are still
  worth asking for.
- **The output channel is named "ClipShot"**, not "clipshot". If you had it
  pinned in the Output panel, select it again.

### Fixed

- **The resize bounds can be cleared.** `clipshot.resize.maxWidth` and
  `clipshot.resize.maxHeight` accept `null`, meaning no limit on that axis, and
  the code has always treated them that way — but they were declared as plain
  integers, so the settings editor refused the value. A feature that shipped and
  could not be reached.
- **Shutdown waits for its own cleanup.** The clipboard handle and any leftover
  temporary file are released asynchronously, and `deactivate()` used to race VS
  Code disposing the extension's subscriptions underneath it. That teardown is
  now owned by the framework and awaited within the shutdown budget.

### Changed

- Activation is one declaration, validated before VS Code is touched: a
  duplicate id or a missing dependency fails at import rather than
  half-registering at runtime.
- The README is rewritten. It had promised the opposite of the log-level
  behaviour above, never named a required VS Code version, and was missing five
  settings from its table.

## [0.2.0] - 2026-07-28

### Fixed

- **`clipshot.logLevel` now works on its own.** Setting it to `debug` or
  `trace` previously appeared to do nothing: the output channel also applied
  VS Code's own log level on top of it, and that level cannot be set by an
  extension, so the messages were filtered out before reaching the panel.
  Running _Developer: Set Log Level_ as a second step is no longer needed.

### Changed

- **Settings are validated when they are read.** A value of the wrong type —
  from a hand-edited `settings.json`, or left over from an older release —
  now falls back to that setting's documented default instead of being passed
  through. Out-of-range numbers keep their existing behavior and are clamped
  into range (a `jpegQuality` of `200` still becomes `100`, not `80`).
- `clipshot.resize.maxWidth` and `clipshot.resize.maxHeight` are now enforced
  as integers, matching how they are declared. A fractional value falls back
  to the default instead of being used.
- The extension package is smaller: 7.73 MB across 97 files, down from
  8.08 MB across 287. A build-time dependency was being shipped alongside the
  bundle that already contained it.

### Internal

- Migrated to `@kkdev92/vscode-ext-kit` 1.1 (from 0.4), moving configuration
  onto a validated schema and consolidating logger, command registration and
  error handling into a single wiring call.
- Extension activation is now covered by unit tests for the first time
  (0% to 95%), raising overall coverage to 89% statements / 77% branches.
- Repaired the end-to-end test harness, which could never run: the npm script
  pointed at an uncompiled path, and the VS Code test host was launched
  against the wrong directory, so the extension was never loaded. It now
  exercises a real VS Code instance in CI-reproducible fashion.
- CI now type-checks both the extension and its tests; previously it ran
  neither.
- Requires Node 22 to build. The published extension is unaffected — it still
  targets the VS Code 1.96 extension host.

## [0.1.13] - 2026-06-13

### Changed

- Cut the number of processes spawned per paste and shortened the clipboard
  pipeline, reducing paste latency.

## [0.1.12] - 2026-02-07

### Changed

- Updated all dependencies to their latest versions.

## [0.1.11] - 2026-02-04

### Changed

- Added marketplace categories to improve discoverability.

## [0.1.10] - 2026-02-04

### Changed

- Project-wide quality pass and an update to `@kkdev92/vscode-ext-kit` 0.2.0.

## [0.1.8] - 2026-02-02

### Added

- Multi-platform VSIX builds, so each platform receives only the native
  binaries it needs.

## [0.1.7] - 2026-02-02

### Fixed

- Bundled the `sharp` dependency correctly in the VSIX; image processing
  failed to load on a clean install without it.

## [0.1.6] - 2026-02-02

### Added

- Image resizing: `clipshot.resize.mode`, `maxWidth`/`maxHeight`, and the
  `ai-optimized` preset for reducing token usage when pasting into AI chats.

## [0.1.5] - 2026-02-01

### Fixed

- Handled PowerShell CLIXML progress messages on Windows, which could be
  mistaken for errors during a clipboard read.

## [0.1.4] - 2026-01-31

### Fixed

- Used the `ImageFormat` object rather than an enum value in the Windows
  PowerShell provider, which failed to resolve on some systems.

## [0.1.3] - 2026-01-31

### Changed

- Documentation updates for the Marketplace listing.

## [0.1.2] - 2026-01-31

### Changed

- Sped up the clipboard paste pipeline.

## [0.1.1] - 2026-01-30

### Added

- Automatic insert-format detection: Markdown files receive <code>![alt]&#40;path)</code>,
  HTML files receive an `<img>` tag, and everything else receives the path.

## [0.1.0] - 2026-01-30

Initial release.

### Added

- Paste clipboard images straight into the editor with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>
  (<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> on macOS), saving the image to
  the workspace and inserting a relative path.
- Windows, macOS and Linux clipboard support.
- Configurable save directory, file name pattern, output format
  (PNG/JPEG/WebP) and quality.
- Path validation and sanitization to keep saved files inside the workspace.

[Unreleased]: https://github.com/kkdev92/clipshot/compare/v0.13.1...HEAD
[0.13.1]: https://github.com/kkdev92/clipshot/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/kkdev92/clipshot/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/kkdev92/clipshot/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/kkdev92/clipshot/compare/v0.10.3...v0.11.0
[0.10.3]: https://github.com/kkdev92/clipshot/compare/v0.10.2...v0.10.3
[0.10.2]: https://github.com/kkdev92/clipshot/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/kkdev92/clipshot/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/kkdev92/clipshot/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/kkdev92/clipshot/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/kkdev92/clipshot/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/kkdev92/clipshot/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/kkdev92/clipshot/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/kkdev92/clipshot/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/kkdev92/clipshot/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/kkdev92/clipshot/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/kkdev92/clipshot/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/kkdev92/clipshot/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/kkdev92/clipshot/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/kkdev92/clipshot/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/kkdev92/clipshot/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/kkdev92/clipshot/compare/v0.1.13...v0.2.0
[0.1.13]: https://github.com/kkdev92/clipshot/compare/v0.1.12...v0.1.13
[0.1.12]: https://github.com/kkdev92/clipshot/compare/v0.1.11...v0.1.12
[0.1.11]: https://github.com/kkdev92/clipshot/compare/v0.1.10...v0.1.11
[0.1.10]: https://github.com/kkdev92/clipshot/compare/v0.1.8...v0.1.10
[0.1.8]: https://github.com/kkdev92/clipshot/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/kkdev92/clipshot/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/kkdev92/clipshot/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/kkdev92/clipshot/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/kkdev92/clipshot/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/kkdev92/clipshot/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/kkdev92/clipshot/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/kkdev92/clipshot/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/kkdev92/clipshot/releases/tag/v0.1.0
