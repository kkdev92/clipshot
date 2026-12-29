# Paste a path into a shell or an AI tool

[ClipShot](../README.md) · [All guides](README.md)

Open a trusted folder. Copy a screenshot to the clipboard, focus the
integrated terminal and press **Ctrl+Shift+V** (**Cmd+Shift+V** on macOS).
Use the image itself. Copying a file from Explorer only works in an editor.
For terminal paste, [check the required clipboard helper](troubleshooting.md#platform-requirements).

## Terminal shortcut

By default, ClipShot tries to add `clipshot.pasteImage` to
`terminal.integrated.commandsToSkipShell` in **User** settings on activation.
This lets VS Code handle the shortcut while the terminal has focus.
An existing opt-out (`-clipshot.pasteImage`) is respected.

Set `clipshot.terminal.registerShortcut` to `false` before activation to
prevent automatic registration. Disabling it later leaves any existing entry
in place. To undo that change, remove just the added entry from User settings.
**ClipShot: Enable Shortcut in Integrated Terminal** tries to register the
command manually and reports the result.

## Where the Path Goes

| Focus | With a screenshot | Without an image |
| --- | --- | --- |
| Editor | Insert a reference for that language or a path | Open the preview in Markdown or paste text in a regular text editor |
| Integrated terminal | Insert the saved path without a newline | Use the terminal’s usual paste behavior |
| Other views where ClipShot handles the shortcut | Copy the saved path to the clipboard | Paste text |

VS Code handles the shortcut itself in chat input, in Markdown preview and
on a selected notebook cell. In the Agents window, ClipShot uses the active
session’s folder. If a Markdown or HTML file opens as a preview, use
**View: Reopen Editor With...** to reopen it as text before pasting.

Some applications, such as spreadsheets, copy both an image and text.
The shortcut prefers the picture in an editor and the text in the terminal.
To request the image explicitly, choose **Paste Image** from the terminal’s
context menu. On Windows, use Shift+right-click if right-click pastes text.
That menu item pastes nothing and says so when the clipboard holds no image.
**ClipShot: Paste Image** in the Command Palette targets the editor.

## In the Terminal

With `clipshot.terminal.target` set to `terminal` and `clipshot.insert.format`
set to `auto` or `path`, `clipshot.terminal.delivery` controls how the path arrives.

| Value | What the terminal receives |
| --- | --- |
| `auto` | A pasted absolute path for a recognized command-line AI tool, typed text otherwise |
| `type` | Typed text using the shell path rules below |
| `paste` | An absolute path sent as a bracketed paste |

For typed text, ClipShot uses the current shell folder if VS Code reports
one inside the workspace folder. If the current folder is unknown, the path
is relative to the workspace folder. A known folder outside it can produce
an absolute path. Check the path and quoting before submitting the line.

Some AI tools recognize a pasted path as an attachment. If yours shows
only text, try `paste` and check the tool’s own attachment support. A program
without bracketed paste support may display the control sequences. A fixed
document format such as `markdown` sends the reference as text.

The path goes to the terminal you pressed the shortcut in. If that terminal is
no longer the active one by the time the image is saved — you switched to
another, or it closed — the path goes to the clipboard instead.

Set `clipshot.terminal.target` to `clipboard` to copy the path instead of
sending it to the terminal. The image is saved either way.

Use `clipshot.terminal.saveDirectory` to keep temporary screenshots separate
from documentation images. For example, add these two settings together.

```jsonc
{
  "clipshot.saveDirectory": "docs/images",
  "clipshot.terminal.saveDirectory": ".clipshot"
}
```

Some AI tools leave out what Git ignores. If yours does not find the image, use
a folder that is not ignored.

## Using Another Shortcut

To keep the Markdown preview shortcut available even with an image on the
clipboard, run **Preferences: Open Keyboard Shortcuts (JSON)** and merge
the following entries into the existing array. On macOS replace
`ctrl+shift+v` in the first entry with `cmd+shift+v`.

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

Keep `"args": { "surface": "terminal" }` on the terminal entry. Without it,
ClipShot targets the editor.
