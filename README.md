# ClipShot

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![CI](https://github.com/kkdev92/clipshot/actions/workflows/ci.yml/badge.svg)](https://github.com/kkdev92/clipshot/actions/workflows/ci.yml)
[![VS Code Marketplace](https://badgen.net/vs-marketplace/v/kkdev92.clipshot)](https://marketplace.visualstudio.com/items?itemName=kkdev92.clipshot)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue.svg)](https://www.typescriptlang.org/)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/14051/badge)](https://www.bestpractices.dev/projects/14051)

Paste a clipboard image into your workspace and get a relative path at the cursor — one keystroke, no save dialog, no file manager.
Images are processed on your machine and saved in your workspace. Nothing is uploaded to a service.
*Built for fast docs — paste once, keep writing.*

> **Status:** Active (best-effort maintenance)

---

## Table of Contents

Before reporting a problem or working on this project, read the [project guide](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md).

- [Features](#features)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Why ClipShot](#why-clipshot)
- [Usage](#usage)
- [Known Limitations](#known-limitations)
- [Configuration](#configuration)
- [How It Works](#how-it-works)
- [Security and Privacy](#security-and-privacy)
- [Platform Requirements](#platform-requirements)
- [Troubleshooting](#troubleshooting)
- [Changelog](#changelog)
- [Contributing](#contributing)
- [Support & Maintenance Policy](#support--maintenance-policy)
- [License](#license)
- [Acknowledgments](#acknowledgments)

---

## Features

- **One Keystroke**: `Ctrl+Shift+V` (`Cmd+Shift+V` on macOS) saves the clipboard image and inserts a path at the cursor
- **Direct in an Editor**: The image comes from VS Code's own paste, so no clipboard tool has to start
- **Image Files Too**: Copy one or several in your file manager or in the Explorer view. A file from outside the workspace is saved in its own format; one that is inside is linked, not copied
- **Non-Intrusive**: A dedicated shortcut, so ordinary paste keeps working exactly as it did. With no image on the clipboard, it does what VS Code does with that shortcut
- **Works in the Integrated Terminal**: A shell gets the path typed in, and a command-line AI tool gets it as a paste, which is where such tools take an image from. Nothing is executed
- **Works in a Remote Window**: In a container, in WSL or over SSH, the clipboard is on your computer and the workspace is not. ClipShot reads the one and saves into the other
- **Format Aware**: Markdown gets <code>![alt]&#40;path)</code>, HTML gets `<img …>`, everything else gets the bare path
- **Resizing**: Fit images within bounds, or use the `ai-optimized` preset to cut the tokens an image costs in a chat
- **Output Formats**: PNG, JPEG or WebP, with quality settings for the lossy two
- **Cross-Platform**: Windows, macOS and Linux, on x64 and ARM64
- **Local by Design**: No network requests, no telemetry — the image goes into your workspace and nowhere else
- **Safe Paths**: Saves are confined to the workspace, and a symbolic link cannot lead one out of it

---

## Installation

### Install from VS Code Marketplace (recommended)

- Open the Extensions view (`Ctrl+Shift+X`)
- Search for **ClipShot**
- Click **Install**

You can also open the Marketplace page directly:

- <https://marketplace.visualstudio.com/items?itemName=kkdev92.clipshot>

### Build from Source (for contributors)

> If you just want to use ClipShot, installing from the Marketplace is the easiest option.

```bash
git clone https://github.com/kkdev92/clipshot.git
cd clipshot
npm install
npm run package
```

---

## Quick Start

1. Copy an image to the clipboard — a screenshot, **Copy Image** from a browser, or an image file
2. Put the cursor where the path should go
3. Press `Ctrl+Shift+V` (`Cmd+Shift+V` on macOS)
4. The image is saved under `.clipshot/` and its relative path is inserted

`ClipShot: Paste Image` in the Command Palette does the same thing.

---

## Why ClipShot

Getting a screenshot into a document is usually four steps that have nothing to
do with writing: save it somewhere, give it a name, move it next to the
document, then type the link. Each one is small and none of them is the thing
you were doing.

ClipShot collapses that into the paste. The file lands in your workspace with a
timestamped name, and the reference appears at the cursor in whatever form the
file you are editing wants.

Everything happens on your machine. That matters for the case this was built
for — internal design docs and notes that should not be uploaded to a service
just to end up in a document.

---

## Usage

The inserted reference depends on the file you are editing, in `auto` mode:

- **Markdown** → <code>![filename]&#40;relative/path.png)</code>
- **HTML** → <code>&lt;img src="relative/path.png" alt="filename" /></code>
- **Anything else** → `relative/path.png`

Set `clipshot.insert.format` to `path`, `markdown` or `html` to pin one instead.
`clipshot.insert.altSource` decides what the alt text says: the file name, or
the fixed string in `clipshot.insert.altLiteral`.

The path in Markdown and HTML is relative to the file you paste into, so the
image shows wherever that file sits; in a cell of a notebook, it is relative to
the notebook, and for a file on a different drive from the workspace, it is a
`file:` URL. The bare path is relative to the workspace root, which is where a
terminal usually starts. Characters a link cannot carry as they are, such as a
space, a parenthesis or `#`, are percent-encoded.

### Where the Path Goes

`Ctrl+Shift+V` puts the path wherever you pressed it:

| You pressed it in | With an image | Without one |
| --- | --- | --- |
| An editor | The path is inserted at the cursor, formatted for that file | The text is pasted. In a Markdown file, the preview opens |
| The integrated terminal | The path goes into the terminal. No newline is sent, so nothing runs until you press Enter | The text is pasted the terminal's own way, with the question it can ask before several lines |
| Anywhere else | The path goes to the clipboard and the notification says so — press `Ctrl+V` | The text is pasted |

The shortcut stays VS Code's own in the chat input, where it pastes as plain
text, and on a selected notebook cell, where it pastes a cell above.

ClipShot runs in the Agents window of VS Code too, and saves into the folder of
the session you have open. Markdown and HTML files open rendered there: reopen
one as text, with **View: Reopen Editor With...**, before you paste into it.

Cells copied from a spreadsheet are on the clipboard as a picture and as text.
An editor gets the picture then, and any other place gets the text.

### Image Files

Image files can be copied too, in your file manager or in VS Code's Explorer
view, and pasted into an editor. Several files get a line each.

| The file is | What happens |
| --- | --- |
| Outside the workspace | It is saved under `clipshot.saveDirectory` as it is, in its own format. It is converted only if you set `clipshot.output.format` to something other than `png`, and resized only if it exceeds the bounds you set |
| In the workspace already | Nothing is saved. The path of that file is inserted |

GIF, SVG, BMP and ICO files are never converted or resized. A TIFF file is
always converted, because few browsers show one.

### In the Terminal

There is no file type to read here, so `auto` produces the bare path rather
than Markdown or HTML. Pin `clipshot.insert.format` if you want a specific one
in the terminal too. A path containing a space arrives quoted.

A shell needs the path as text, and ClipShot types it. Command-line AI tools
that attach images look for the full path of one in what is *pasted*, and leave
a path that is typed as text. So while VS Code recognizes such a tool in the
terminal, ClipShot pastes the full path instead. `clipshot.terminal.delivery`
changes that:

| Value | What the terminal gets |
| --- | --- |
| `auto` | The full path as a paste while an AI tool is running, and the relative path as typing otherwise |
| `type` | Always the relative path, as typing |
| `paste` | Always the full path, as a paste. For an AI tool that VS Code does not recognize; a program that does not expect a paste can show the marks around it as text |

The path goes to the terminal you pressed the shortcut in. If that terminal is
no longer the active one by the time the image is saved — you switched to
another, or it closed — the path goes to the clipboard instead.

Set `clipshot.terminal.target` to `clipboard` if you would rather ClipShot did
not write into whatever is running in your terminal; the path goes to the
clipboard there as well. The image is saved either way.

### In a Remote Window

In a window that is connected to a container, to WSL or to another machine over
SSH, the clipboard is on your computer and the workspace is not. ClipShot runs
on your computer then, and saves the image into the workspace over there,
through the connection VS Code has already. Everything above works the same way.
The path is the one on the remote machine, so an AI tool that runs in the
terminal there can open the image.

ClipShot has to be installed on your own computer for that. If you have it in
the remote window only, choose **Install Locally** on it in the Extensions view.
Until then, it runs on the remote machine, which has no access to your
clipboard: an image can be pasted into an editor, where VS Code hands it over,
but not in the terminal or anywhere else.

### Using Another Shortcut

VS Code opens the Markdown preview with `Ctrl+Shift+V`, and ClipShot leaves it
that while there is no image on the clipboard. To keep the two apart, give
ClipShot a shortcut of its own: run **Preferences: Open Keyboard Shortcuts
(JSON)** and add

```jsonc
[
  // On macOS: "cmd+shift+v"
  { "key": "ctrl+shift+v", "command": "-clipshot.pasteImage" },
  { "key": "shift+alt+v", "command": "clipshot.pasteImage", "when": "editorTextFocus" },
  {
    "key": "shift+alt+v",
    "command": "clipshot.pasteImage",
    "when": "terminalFocus",
    "args": { "surface": "terminal" }
  }
]
```

`args` tells ClipShot that the terminal has the focus, which an extension cannot
find out by itself. Without it, the path goes into the editor.

### File Name Pattern Tokens

`clipshot.fileName.pattern` accepts:

| Token | Meaning |
| --- | --- |
| `${yyyy}` | 4-digit year |
| `${MM}` | 2-digit month |
| `${dd}` | 2-digit day |
| `${HH}` | 2-digit hour |
| `${mm}` | 2-digit minute |
| `${ss}` | 2-digit second |
| `${seq3}` | Sequence number, `clipshot.fileName.sequenceDigits` wide |

Saving never replaces an existing file. If the name is taken — a pattern
without `${ss}` repeats, as the sequence number counts within each second —
`${seq3}` moves on to the next free number, and a pattern without it gets `_1`,
`_2`, … before the extension. The path inserted is the name actually saved.

### Resizing

`clipshot.resize.mode` is `off` by default. Set it to `fit` and images are
scaled to fit within the bounds while keeping their aspect ratio. Images
already smaller than the bounds are left alone — nothing is ever upscaled.

```jsonc
// Fit within a custom box
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.maxWidth": 800,
  "clipshot.resize.maxHeight": 600
}
```

Either bound can be `null`, meaning "no limit on this axis" — clear the field in
the settings editor and the other dimension scales freely.

```jsonc
// Cap the width at 800, let the height be whatever it needs to be
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.maxWidth": 800,
  "clipshot.resize.maxHeight": null
}
```

`clipshot.resize.preset` overrides both bounds when set. `ai-optimized` caps at
1200×1200, which is the useful one for pasting into a chat where image size
becomes token cost.

```jsonc
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.preset": "ai-optimized"
}
```

---

## Known Limitations

- **A workspace folder must be open.** There is nowhere to save the image otherwise, and the extension says so rather than picking a directory for you
- **Trusted workspaces only.** ClipShot writes files, which is not something to do in a window you have told VS Code not to trust
- **Resizing and format conversion need the bundled `sharp` binary.** If it fails to load on your platform, the paste still works — the image is saved as the clipboard gave it, at its original size and in its original format, and the output channel says why
- **Outside an editor, the clipboard is read through a platform tool** (see [How It Works](#how-it-works)); an application that puts an image on the clipboard in an unusual format may not be recognized
- **Image files can be pasted into an editor only.** In the terminal and elsewhere, the clipboard has to hold the picture itself
- **`editor.pasteAs.enabled` has to be on for the quick way in an editor.** With this VS Code setting turned off, a platform tool reads the picture there as well, and image files are not pasted
- **In a remote window, nothing is saved through a symbolic link.** VS Code does not tell an extension where a link on the other machine leads, so a save directory that is one, or is inside one, is refused. The workspace folder itself can be a link
- **One paste at a time.** A second paste while one is in flight is declined rather than queued

---

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `clipshot.enabled` | `true` | Enable or disable the extension. While it is off, the shortcut is VS Code's own |
| `clipshot.logLevel` | `info` | Floor for the *ClipShot* output channel. VS Code's own log level applies first — see [Troubleshooting](#troubleshooting) |
| `clipshot.saveDirectory` | `.clipshot` | Where images go, relative to the workspace root — in a multi-root workspace, the root of the folder holding the file you paste into |
| `clipshot.fileName.pattern` | `image_${yyyy}${MM}${dd}_${HH}${mm}${ss}_${seq3}` | File name pattern |
| `clipshot.fileName.sequenceDigits` | `3` | Width of `${seq3}`, 1–6 |
| `clipshot.output.format` | `png` | `png` / `jpeg` / `webp`. With `png`, an image *file* keeps its own format — see [Image Files](#image-files) |
| `clipshot.output.jpegQuality` | `80` | JPEG quality, 1–100 |
| `clipshot.output.webpQuality` | `80` | WebP quality, 1–100 |
| `clipshot.resize.mode` | `off` | `off` / `fit` |
| `clipshot.resize.maxWidth` | `1200` | Width bound in pixels, 1–16384, or `null` for no limit |
| `clipshot.resize.maxHeight` | `1200` | Height bound in pixels, 1–16384, or `null` for no limit |
| `clipshot.resize.preset` | `null` | `ai-optimized` caps at 1200×1200 and overrides both bounds |
| `clipshot.insert.format` | `auto` | `auto` / `path` / `markdown` / `html` |
| `clipshot.insert.altSource` | `filename` | `filename` / `literal` |
| `clipshot.insert.altLiteral` | `image` | Alt text when `altSource` is `literal` |
| `clipshot.limits.maxFileSizeMB` | `10` | Largest image to save, 1–100 MB |
| `clipshot.notifications.level` | `all` | `all` / `errors` / `none` |
| `clipshot.terminal.registerShortcut` | `true` | Add `clipshot.pasteImage` to `terminal.integrated.commandsToSkipShell` so `Ctrl+Shift+V` reaches ClipShot in the integrated terminal — see [Troubleshooting](#troubleshooting) |
| `clipshot.terminal.target` | `terminal` | Where the path goes with a terminal focused: `terminal` puts it in, `clipboard` leaves it for `Ctrl+V` |
| `clipshot.terminal.delivery` | `auto` | `auto` / `type` / `paste` — see [In the Terminal](#in-the-terminal) |

A value outside its documented range is clamped rather than rejected: a
`jpegQuality` of `200` becomes `100`, not the default. The output channel says
what happened.

---

## How It Works

VS Code hands an image on the clipboard to an extension only in the middle of a
paste. So in an editor, the shortcut asks VS Code to paste, and ClipShot turns
what is on the clipboard into the text to insert. It is registered for that one
paste only, so ordinary ones do not pass through it.

The terminal and the other places take no such paste, and outside of one
`env.clipboard` is text only. There ClipShot asks the operating system, through
the tool each platform provides:

| Platform | Tool |
| --- | --- |
| Windows | PowerShell (`Get-Clipboard`, via .NET's clipboard API) |
| macOS | `pngpaste` when installed, otherwise `osascript` and NSPasteboard |
| Linux | `wl-paste` on Wayland, `xclip` on X11 — whichever is present |

An image that is to be saved in the format it came in is written as it is,
apart from its metadata. [Sharp](https://sharp.pixelplumbing.com/) processes it
if resizing, a format change or a better compression is called for. It is
written to a temporary file with a cryptographically random name first, and
moved into place under `clipshot.saveDirectory` without replacing any file
already there. The temporary file is removed whether the paste succeeds or not.
In a remote window, VS Code's own file access does this on the other machine.

Activation, settings, logging and shutdown are handled by
[@kkdev92/vscode-ext-kit](https://github.com/kkdev92/vscode-ext-kit): the
extension declares what it contributes and the framework validates that
declaration before VS Code is touched, then owns the single path back out —
including the asynchronous cleanup of the clipboard handle and any temporary
file still on disk.

---

## Security and Privacy

ClipShot handles data that is often confidential — screenshots of internal
tools, of code, of documents — so the design keeps it in your workspace.

- **No Network**: The extension makes no network requests and contains no networking code. Nothing about the image is sent to a service, and there is nothing to opt out of. In a remote window the image has to get to the workspace on the other machine; VS Code takes it there, over the connection it has open
- **No Telemetry**: No usage data is collected
- **Nothing Variable On A Command Line**: The clipboard scripts are constants — Base64-encoded and passed as `-EncodedCommand` on Windows, single-quote escaped on macOS. The one value that changes per paste, the temporary file path, travels in an environment variable, so there is no string for it to be injected into. Where a tool does take a variable argument it is invoked with an argument array rather than a shell string
- **Path Confinement**: The destination is resolved with `realpath` and checked to be inside the workspace, so neither a crafted file-name pattern nor a symlink can write outside it. In a remote window, where an extension cannot find out where a link leads, a save directory reached through one is refused
- **Random Temporary Names**: Temporary files use 16 bytes from `crypto.randomBytes`, and are removed on both the success and failure paths
- **Metadata**: A screenshot, or any other picture that is not a file, is saved without metadata. A copied *file* is saved as it is, and a photo can say when and where it was taken; converting or resizing it leaves that out
- **Size Limit**: An image larger than `clipshot.limits.maxFileSizeMB` is refused before it is written
- **Trusted Workspaces Only**: The extension declares that it needs a trusted workspace, because it writes files into one

Worth being explicit about the limits: spawning a platform clipboard tool means
trusting that tool and the PATH it is found on, and confining writes to the
workspace is a check against mistakes and crafted inputs, not an OS-level
sandbox.

CI builds a VSIX for each of the six supported targets, unpacks it, checks that
the `sharp` native binary that target needs is inside, and loads the module to
confirm it works.

For the full policy and for vulnerability reporting, see the [security section of the project guide](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md#security-and-private-reports).

---

## Platform Requirements

- **VS Code 1.147 or later**
- Windows, macOS or Linux, on x64 or ARM64

In an editor, VS Code hands over the image, and nothing else is needed. In the
terminal and elsewhere, ClipShot uses a tool of the platform. In a remote
window, that is the platform of your own computer, and nothing has to be
installed on the other machine:

| Platform | Needs |
| --- | --- |
| Windows | Windows 10/11. PowerShell 5.1 or 7 — 5.1 ships with Windows |
| macOS | macOS 10.15 or later. Nothing to install; `pngpaste` is used if you have it, and makes pasting faster |
| Linux | `wl-clipboard` on Wayland, or `xclip` on X11 |

ClipShot is published as a separate VSIX per target — `win32-x64`,
`win32-arm64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, `linux-arm64` — so the
one you install carries only your own platform's image-processing binary
instead of all six. VS Code picks the right one for you.

CI runs the test suite on Windows, macOS and Linux, and builds and verifies all
six.

> **Upgrading?** The minimum VS Code version is now 1.147 — it was 1.138 from
> 0.9.0, 1.137 from 0.7.0, 1.136 from 0.5.0, 1.134 from 0.4.0, 1.125 from 0.3.0,
> and 1.96 before that. Older installations keep the version they have and stop
> receiving updates.

---

## Troubleshooting

### Any Platform

- **"No workspace folder open"**: ClipShot saves into the workspace, so it needs one. Open a folder and try again
- **Path not inserted, but the image was saved**: Nothing had focus that ClipShot could write to. The path was copied to the clipboard instead — press `Ctrl+V`
- **The path went into an editor instead of the terminal**: The shortcut in your own `keybindings.json` does not say that it was pressed in the terminal. Give it an entry for the terminal as well — see [Using Another Shortcut](#using-another-shortcut)
- **The Markdown preview opened instead of a paste**: The clipboard holds no image, and that is what the shortcut does in VS Code then. Paste text with `Ctrl+V`
- **An AI tool in the terminal shows the path as text**: VS Code did not recognize it. Set `clipshot.terminal.delivery` to `paste`
- **"ClipShot runs on the remote machine here"**: It is installed in the remote window only, and your clipboard is on your own computer. Install it there as well — see [In a Remote Window](#in-a-remote-window)
- **Images are not being resized or converted**: For resizing, check `clipshot.resize.mode` is `fit`. Then check the output channel — if the bundled `sharp` binary failed to load, resizing and format conversion are skipped and the reason is logged
- **`Ctrl+Shift+V` does nothing while the integrated terminal has focus**: A key press in the terminal belongs to the program running there unless the command is on `terminal.integrated.commandsToSkipShell`. ClipShot adds `clipshot.pasteImage` to that list the first time it activates. If the entry is not there — `clipshot.terminal.registerShortcut` is off, or the write did not go through — run **ClipShot: Enable Shortcut in Integrated Terminal** from the Command Palette, which reports what it found. An entry reading `-clipshot.pasteImage` is read as a deliberate opt-out and left alone
- **Need more detail in the logs**: Open **View → Output → ClipShot**, then set the level in the panel's own dropdown or via `Developer: Set Log Level`. `clipshot.logLevel` is a *floor* on top of that: it can make the log quieter, but it cannot turn on output that VS Code's level is already filtering out

### Windows

- **PowerShell execution policy error**: Outside an editor, the clipboard read runs a PowerShell command. Adjust your execution policy, or run VS Code from a shell where it is permitted
- **No image detected in the terminal**: Make sure the clipboard holds a picture — copying a *file* in Explorer is not the same, and works in an editor only

### macOS

- **Permission denied**: Grant VS Code access under System Settings → Privacy & Security → Accessibility
- **Pasting into the terminal feels slow**: `osascript` is the fallback and pays a startup cost per paste. `brew install pngpaste` removes it

### Linux

- **No clipboard tool found**: Pasting outside an editor needs the one for your session

  ```bash
  # Wayland
  sudo apt install wl-clipboard

  # X11
  sudo apt install xclip
  ```

- **Empty image**: Some applications put images on the clipboard in a format the tool does not offer as PNG. Try copying from a different source

---

## Changelog

Release notes are in [CHANGELOG.md](CHANGELOG.md).

---

## Contributing

Start with the [project guide](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md) for development and verification. To submit an issue or pull request, see the [shared contribution guidelines](https://github.com/kkdev92/.github/blob/main/CONTRIBUTING.md).

---

## Support & Maintenance Policy

For a bug report, follow the [reporting instructions](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md#reporting-a-problem).

ClipShot is a personal hobby project maintained in spare time.
The project is active, but support is best-effort: I'll do my best to review issues and PRs, and releases may be a bit slow sometimes — thank you for your patience.

Security-related reports should follow [SECURITY.md](SECURITY.md).
Really appreciate you using ClipShot 💛

---

## License

ClipShot is licensed under the MIT License — see [LICENSE](LICENSE).

Copyright and licence notices for the third-party code shipped inside the VSIX are collected in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

## Acknowledgments

- Image processing by [Sharp](https://sharp.pixelplumbing.com/), and libvips beneath it
- Extension framework by [@kkdev92/vscode-ext-kit](https://github.com/kkdev92/vscode-ext-kit)
- Faster macOS clipboard reads, when installed, by [pngpaste](https://github.com/jcsalterego/pngpaste)
