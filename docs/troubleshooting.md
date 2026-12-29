# Troubleshoot a paste

[ClipShot](../README.md) · [All guides](README.md)

First identify where you pasted. The editor and the terminal can use different clipboard paths.

## Troubleshooting

### Any Platform

| Symptom | What to check |
| --- | --- |
| “There is no folder for the image” | Open a trusted folder or save the document first. Terminal paste requires a folder. |
| The file was saved but no path appeared | Check the notification. If the original destination was unavailable, the path may be on the clipboard. |
| The path went to the editor instead of the terminal | Use the shortcut with terminal focus. A custom keybinding needs the [terminal argument](terminal.md#using-another-shortcut). |
| Markdown preview opened | The shortcut found no image. Copy a screenshot again or use ordinary paste for text. |
| The terminal ignores the shortcut | Check [terminal shortcut registration](terminal.md#terminal-shortcut). |
| An AI tool received plain text | Try [bracketed paste](terminal.md#in-the-terminal) if your tool accepts pasted image paths. |
| “ClipShot runs on the remote machine here” | [Install the extension locally](remote-development.md#in-a-remote-window) for access to your clipboard. |
| The dimensions or format did not change | Check `clipshot.resize.mode`, the preset, and the [file type](documents.md#image-files). Look for a `sharp` load error in **Output → ClipShot**. |

For debug logs, choose **Developer: Set Log Level** and set **ClipShot** to
**Debug**. Set `clipshot.logLevel` to `debug` as well. Review the output for
sensitive paths before sharing it. [Report a problem](../PROJECT_GUIDE.md#reporting-a-problem).

### Windows

If PowerShell is restricted, try pasting the screenshot into an editor with
`editor.pasteAs.enabled` enabled. On a managed machine, check with your
administrator before changing any policy. The terminal needs an actual
clipboard image, even if the editor accepts a copied file.

### macOS

Check the exact error in **Output → ClipShot** before changing system
permissions. The terminal uses `pngpaste` when available and falls back
to `osascript`. If you already use Homebrew, `brew install pngpaste` is optional.

### Linux

Choose the helper for your display session. On Debian or Ubuntu, use
`sudo apt install wl-clipboard` for Wayland or `sudo apt install xclip`
for X11. If the clipboard appears empty, try a screenshot from a different
application.

## Known Limitations

- **Destination.** ClipShot requires a trusted workspace. Without a folder,
  paste into a saved document. Its directory serves as the base for saving.
- **Image processing.** If `sharp` fails to load, ClipShot may save the
  original format and dimensions. A required conversion, such as TIFF,
  can fail.
- **Clipboard access.** Outside the editor, ClipShot uses a
  [platform helper](implementation.md#how-it-works). It may not recognize
  every clipboard format. The editor also uses a helper when
  `editor.pasteAs.enabled` is off, and cannot accept copied files in that mode.
- **Remote paths.** A remote save directory cannot be a symbolic link or
  sit below one. The workspace root itself can be a link.
- **Concurrent pastes.** Wait for a paste to finish before starting another.

## Platform Requirements

- **VS Code 1.147 or later**
- Windows, macOS or Linux, on x64 or ARM64

With `editor.pasteAs.enabled` on, VS Code normally supplies the image to
the editor. For terminal paste, check the operating system on the computer
that owns the clipboard, including when connected to a remote workspace.

| Platform | Needs |
| --- | --- |
| Windows | Windows 10/11. PowerShell 5.1 or 7 — 5.1 ships with Windows |
| macOS | The built-in `osascript` helper or optional `pngpaste` |
| Linux | `wl-clipboard` on Wayland, or `xclip` on X11 |

ClipShot is published as a separate VSIX per target — `win32-x64`,
`win32-arm64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, `linux-arm64` — so the
one you install carries only your own platform's image-processing binary
instead of all six. VS Code picks the right one for you.

CI runs the test suite on Windows, macOS and Linux, and builds and verifies all
six.

If VS Code stops offering updates, check the minimum version above.
Older installations can remain on an earlier release. See the
[change log](../CHANGELOG.md) for release-specific requirements.
