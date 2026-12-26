# ClipShot

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![CI](https://github.com/kkdev92/clipshot/actions/workflows/ci.yml/badge.svg)](https://github.com/kkdev92/clipshot/actions/workflows/ci.yml)
[![VS Code Marketplace](https://badgen.net/vs-marketplace/v/kkdev92.clipshot)](https://marketplace.visualstudio.com/items?itemName=kkdev92.clipshot)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue.svg)](https://www.typescriptlang.org/)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/14051/badge)](https://www.bestpractices.dev/projects/14051)

Paste a clipboard image into your workspace and get a reference to it at the cursor — one keystroke, no save dialog, no file manager.
Images are processed on your machine and saved in your workspace. Nothing is uploaded to a service.
*Built for fast docs — paste once, keep writing.*

> **Status:** Active (best-effort maintenance)

![Two screenshots are pasted into Markdown release notes with Ctrl+Shift+V, and appear in the preview beside them](images/paste-into-markdown.gif)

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

- **One Keystroke**: `Ctrl+Shift+V` (`Cmd+Shift+V` on macOS) saves the clipboard image and inserts a reference to it at the cursor
- **Direct in an Editor**: The image comes from VS Code's own paste, so no clipboard tool has to start
- **Format Aware**: Markdown gets <code>![alt]&#40;path)</code>, and HTML, AsciiDoc, reStructuredText, LaTeX and Typst get a reference of their own. Everything else gets the path. A template of yours can take the place of any of them
- **Image Files Too**: Copy one or several in your file manager or in the Explorer view. A file from outside the workspace is saved in its own format; one that is inside is linked, not copied
- **Folders the Way You Want Them**: One for all images, one next to each document, one per language, and another for what you paste into the terminal
- **Easy to Clean Up**: **Undo** takes a reference out and its image away, and **Find Unused Images** lists the ones that no file mentions any more
- **Non-Intrusive**: A dedicated shortcut, so ordinary paste keeps working exactly as it did. With no image on the clipboard, it does what VS Code does with that shortcut
- **Works in the Integrated Terminal**: A shell gets the path typed in, and a command-line AI tool gets it as a paste, which is where such tools take an image from. Nothing is executed
- **Works in a Remote Window**: In a container, in WSL or over SSH, the clipboard is on your computer and the workspace is not. ClipShot reads the one and saves into the other
- **Resizing**: Fit images within bounds of your own, or use a preset to cut the tokens an image costs in a chat
- **Output Formats**: PNG, JPEG or WebP, with quality settings, lossless WebP, and PNG with 256 colors for small screenshots
- **Cross-Platform**: Windows, macOS and Linux, on x64 and ARM64
- **English and Japanese**: Messages, commands and settings are in the display language of VS Code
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
4. The image is saved under `.clipshot/` and a reference to it is inserted

**Paste Image** in the context menu of a document or of the terminal does the
same, and so does `ClipShot: Paste Image` in the Command Palette.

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

What is inserted depends on the file you are editing, while
`clipshot.insert.format` is `auto`:

| Document | Reference |
| --- | --- |
| Markdown, MDX, Quarto, R Markdown, and prompt or instruction files | <code>![alt]&#40;path)</code> |
| HTML | <code>&lt;img src="path" alt="alt" /></code> |
| AsciiDoc | `image::path[alt]` on a line of its own, `image:path[alt]` within one |
| reStructuredText | An `image` directive, with `:alt:` |
| LaTeX | `\includegraphics{path}` |
| Typst | `#image("path", alt: "alt")` |
| Anything else | The path alone |

What counts is the language that VS Code shows for the file. For AsciiDoc, MDX,
Quarto and Typst, that takes an extension that adds the language.

Set `clipshot.insert.format` to `path`, `markdown`, `html`, `asciidoc`,
`restructuredtext`, `latex` or `typst` to have the same one everywhere.

A reference points at the image from the file you paste into, so the image shows
wherever that file sits. In a cell of a notebook, it starts from the notebook.
A path alone is relative to the workspace folder, which is where a terminal
usually starts. In Markdown and HTML, characters a link cannot carry as they
are, such as a space, a parenthesis or `#`, are percent-encoded.

If you have typed the beginning of a reference already, as in
<code>![Overview]&#40;</code>, only the path is inserted.

### Alternative Text

The alternative text is the name of the image file. With
`clipshot.insert.altSource` set to `literal`, it is the text in
`clipshot.insert.altLiteral`.

To write your own, there are two ways:

- **Before the paste**: Type the text, select it and paste. The reference takes its place, with that text in it
- **After the paste**: Turn `clipshot.insert.selectAlt` on. The alternative text is selected then, so that you can type over it, and Tab goes to the end of the reference

An image is replaced the same way: select its reference and paste, and the new
one takes over the text.

LaTeX gets an alternative text in these cases only, because versions from before
the end of 2021 stop at it.

### A Template of Your Own

`clipshot.insert.template` replaces the reference with a text of your own. It
applies to every document, so it is best set for a single language:

```jsonc
{
  "[markdown]": {
    "clipshot.insert.template": "<img src=\"${url}\" alt=\"${alt}\" width=\"${width}\" />"
  }
}
```

| Variable | Meaning |
| --- | --- |
| `${path}` | Path of the image from the document |
| `${url}` | The same as a link, with `%20` for a space |
| `${workspacePath}` | Path of the image from the workspace folder |
| `${fileName}` | Name of the image file |
| `${alt}` | Alternative text |
| `${width}`, `${height}` | Size of the image in pixels. Empty where it is not known, as for an SVG |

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

**Paste Image** is also in the context menu of the terminal, and of documents
that have a syntax for images. It has the ordinary **Paste** next to it, so it
is about images only: it takes the picture where there is text as well, and
pastes nothing where there is no image. On Windows, a right-click in the
terminal pastes text at once; hold `Shift` to open the menu.

### Where Images Are Saved

Images go into `clipshot.saveDirectory` in the workspace folder, which is
`.clipshot`, under the name that `clipshot.fileName.pattern` gives them. Both
can contain variables:

| Variable | Meaning | In the directory | In the name |
| --- | --- | --- | --- |
| `${documentRelativeDirName}` | Folder of the document, from the workspace folder | Yes | No |
| `${documentBaseName}` | Name of the document, without its extension | Yes | Yes |
| `${documentFileName}` | Name of the document | Yes | Yes |
| `${documentExtName}` | Extension of the document | Yes | Yes |
| `${yyyy}`, `${MM}`, `${dd}` | Year, month and day | Yes | Yes |
| `${HH}`, `${mm}`, `${ss}` | Hour, minute and second | Yes | Yes |
| `${seq3}` | Sequence number, `clipshot.fileName.sequenceDigits` wide | No | Yes |

The ones for the document have the names that VS Code gives them in
`markdown.copyFiles.destination`. In the terminal, and in a document that has
never been saved, they stand for nothing: a part of the directory that comes out
empty is left out, and the name of an image has `image` in it instead.

Like every setting of ClipShot, these can be different for a language, and for
a folder of the workspace:

```jsonc
{
  // A folder next to each document
  "clipshot.saveDirectory": "${documentRelativeDirName}/images",
  // One folder for everything in LaTeX
  "[latex]": {
    "clipshot.saveDirectory": "figures"
  }
}
```

In a workspace with several folders, images go into the one that holds the
document, or that the shell in the terminal is in. In a window without a
folder, the folder of the document takes its place.

Saving never replaces an existing file. If the name is taken — a pattern
without `${ss}` repeats, as the sequence number counts within each second —
`${seq3}` moves on to the next free number, and a pattern without it gets `_1`,
`_2`, … before the extension. The path inserted is the name actually saved.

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

There is no file type to read here, so `auto` produces the path alone. Pin
`clipshot.insert.format` if you want a reference in the terminal too. A path
containing a space arrives quoted.

A shell needs the path as text, and ClipShot types it. The path starts from the
folder that the shell is in, where VS Code knows it, and otherwise from the
workspace folder.

Command-line AI tools that attach images look for the full path of one in what
is *pasted*, and leave a path that is typed as text. So while VS Code recognizes
such a tool in the terminal, ClipShot pastes the full path instead.
`clipshot.terminal.delivery` changes that:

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

A screenshot for an AI tool is often of no use a day later, while the images of
your documents belong in the repository. With `clipshot.terminal.saveDirectory`
the two go into different folders, and one of them can be in your `.gitignore`:

```jsonc
{
  "clipshot.saveDirectory": "docs/images",
  "clipshot.terminal.saveDirectory": ".clipshot"
}
```

Some AI tools leave out what Git ignores. If yours does not find the image, use
a folder that is not ignored.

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

### Taking a Paste Back

The notification for an image in a document has an **Undo** button. It takes
the reference out of the document again and moves the image to the trash, also
after you have typed something else. The undo of the editor takes your typing
back first, and leaves the image in the folder. A remote machine has no trash,
and the image is deleted there.

Nothing is undone if the reference has been changed since, and an image that the
document refers to in another place as well is kept.

### Finding Unused Images

An image whose reference you delete stays in its folder, and so does one that
went to the terminal. **ClipShot: Find Unused Images** in the Command Palette
goes through the folders that ClipShot saves to, and lists the images that no
file in the workspace mentions, the latest first, with their size and date. The
eye shows one of them, and what you choose goes into the trash. Where there is
no trash, as on a remote machine, you are asked before an image is deleted.
An image that has been replaced, or that a file mentions by then, is left alone.
Symbolic links are left out.

![The list of unused images, with two of them chosen and one shown behind it](images/find-unused-images.png)

An image counts as used if its name is anywhere in a text file, whatever the
path in front of it, or in a document that you have not saved yet. A few files
are not looked into, so have a look at the list before you delete anything:

- `node_modules`, `.git`, and what `files.exclude` hides in your settings
- Files over 20 MB, and ones that cannot be read. The list says how many there were
- Names with letters outside ASCII in a file that is not in UTF-8, unless
  `files.encoding` or `files.autoGuessEncoding` tells VS Code the encoding. The
  list counts such a file as one that could not be read
- Files that are no text, such as a PDF or a Word document
- Anything outside the workspace, and the other branches of a repository. An image
  that only a document there mentions is in the list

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

`clipshot.resize.preset` takes the place of both bounds when set. They are made
for pasting into a chat, where the size of an image becomes token cost:

| Preset | Bounds | For |
| --- | --- | --- |
| `compact` | 1200×1200 | The fewest tokens. `ai-optimized` is the same |
| `standard` | 1568×1568 | The size that many AI models look at without making it smaller |
| `detail` | 2576×2576 | Small text, and AI models that take large images |

```jsonc
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.preset": "standard"
}
```

### Output Format

`clipshot.output.format` is `png` by default, which keeps every pixel as it is.
Two settings make screenshots smaller without blurring the text on them:

- `clipshot.output.webpLossless`, with the format set to `webp`, keeps every pixel as well, in a file that is usually smaller than a PNG
- `clipshot.output.pngPalette` saves PNG images with 256 colors at most, where that makes the file smaller. A screenshot of text or code hardly changes; a photo or a gradient does

`jpeg`, and `webp` without `webpLossless`, are for photos. Their quality is in
`clipshot.output.jpegQuality` and `clipshot.output.webpQuality`.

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

---

## Known Limitations

- **Without a folder open, only a saved document can take an image.** It is saved next to that document then. For the terminal, and for a document that has never been saved, there is no such place, and the extension says so rather than picking a directory for you
- **Trusted workspaces only.** ClipShot writes files, which is not something to do in a window you have told VS Code not to trust
- **Resizing and format conversion need the bundled `sharp` binary.** If it fails to load on your platform, a PNG or JPEG image, or an image file, can still be pasted — it is saved at its original size and in its original format, and the output channel says why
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
| `clipshot.saveDirectory` | `.clipshot` | Where images go, from the workspace folder — see [Where Images Are Saved](#where-images-are-saved) |
| `clipshot.fileName.pattern` | `image_${yyyy}${MM}${dd}_${HH}${mm}${ss}_${seq3}` | Name of an image, without the extension |
| `clipshot.fileName.sequenceDigits` | `3` | Width of `${seq3}`, 1–6 |
| `clipshot.output.format` | `png` | `png` / `jpeg` / `webp`. With `png`, an image *file* keeps its own format — see [Image Files](#image-files) |
| `clipshot.output.jpegQuality` | `80` | JPEG quality, 1–100 |
| `clipshot.output.webpQuality` | `80` | WebP quality, 1–100 |
| `clipshot.output.webpLossless` | `false` | Save WebP without any loss. `webpQuality` is not used then |
| `clipshot.output.pngPalette` | `false` | Save PNG with 256 colors at most, where that makes the file smaller |
| `clipshot.resize.mode` | `off` | `off` / `fit` |
| `clipshot.resize.maxWidth` | `1200` | Width bound in pixels, 1–16384, or `null` for no limit |
| `clipshot.resize.maxHeight` | `1200` | Height bound in pixels, 1–16384, or `null` for no limit |
| `clipshot.resize.preset` | `null` | `compact` / `standard` / `detail` / `ai-optimized`, in place of both bounds — see [Resizing](#resizing) |
| `clipshot.insert.format` | `auto` | `auto` / `path` / `markdown` / `html` / `asciidoc` / `restructuredtext` / `latex` / `typst` |
| `clipshot.insert.template` | *(empty)* | Text of your own to insert — see [A Template of Your Own](#a-template-of-your-own) |
| `clipshot.insert.altSource` | `filename` | `filename` / `literal` |
| `clipshot.insert.altLiteral` | `image` | Alternative text when `altSource` is `literal` |
| `clipshot.insert.selectAlt` | `false` | Select the alternative text after a paste, to type over it |
| `clipshot.limits.maxFileSizeMB` | `10` | Largest image to save, 1–100 MB, after resizing and conversion |
| `clipshot.notifications.level` | `all` | `all` / `errors` / `none` |
| `clipshot.terminal.registerShortcut` | `true` | Add `clipshot.pasteImage` to `terminal.integrated.commandsToSkipShell` so `Ctrl+Shift+V` reaches ClipShot in the integrated terminal — see [Troubleshooting](#troubleshooting) |
| `clipshot.terminal.target` | `terminal` | Where the path goes with a terminal focused: `terminal` puts it in, `clipboard` leaves it for `Ctrl+V` |
| `clipshot.terminal.delivery` | `auto` | `auto` / `type` / `paste` — see [In the Terminal](#in-the-terminal) |
| `clipshot.terminal.saveDirectory` | *(empty)* | Where images go that you paste into the terminal. Empty for `clipshot.saveDirectory` |

A value outside its documented range is clamped rather than rejected: a
`jpegQuality` of `200` becomes `100`, not the default. The output channel says
what happened.

Each of these can be set for a workspace folder, and for a language, as in
`"[markdown]": { … }`.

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
| Windows | PowerShell, through .NET's clipboard API |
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
- **Path Confinement**: The destination is resolved with `realpath` and checked to be inside the workspace, or inside the folder of the document where none is open, so neither a crafted file-name pattern nor a symlink can write outside it. In a remote window, where an extension cannot find out where a link leads, a save directory reached through one is refused
- **Random Temporary Names**: Temporary files use 16 bytes from `crypto.randomBytes`, and are removed on both the success and failure paths
- **Metadata**: A screenshot, or any other picture that is not a file, is saved without metadata. A copied *file* is saved as it is, and a photo can say when and where it was taken; converting or resizing it leaves that out
- **Size Limit**: An image that is larger than `clipshot.limits.maxFileSizeMB` after resizing and conversion is refused before it is written, and one over 100 MB before it is looked into
- **Trusted Workspaces Only**: The extension declares that it needs a trusted workspace, because it writes files into one

Worth being explicit about the limits: spawning a platform clipboard tool means
trusting that tool and the PATH it is found on, and confining writes to the
workspace is a check against mistakes and crafted inputs, not an OS-level
sandbox.

CI builds a VSIX for each of the six supported targets, unpacks it, checks that
the `sharp` native binary that target needs is inside, and loads the module. The
x64 packages load with that binary. The ARM64 ones are built on x64 runners, which
can only load the fallback they carry; the one for Apple silicon is loaded on such
a Mac as well when the dependencies or the build scripts change.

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

- **"There is no folder for the image"**: ClipShot saves into the workspace, or next to a document that has been saved. Open a folder, or save the document, and try again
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
