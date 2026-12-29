# Clipboard access and privacy

[ClipShot](../README.md) · [All guides](README.md)

Follow a screenshot from the clipboard to the saved file. [Review platform dependencies](troubleshooting.md#platform-requirements) before diagnosing a missing clipboard helper.

## How It Works

In an editor, ClipShot registers a temporary paste provider for the requested
paste. VS Code supplies the image, and ClipShot returns the reference to
insert. Ordinary paste stays with VS Code.

Outside an editor, VS Code’s clipboard API exposes text only. ClipShot uses
a platform helper to read images there and when editor paste is unavailable.

| Platform | Tool |
| --- | --- |
| Windows | PowerShell, through .NET's clipboard API |
| macOS | `pngpaste` when installed, otherwise `osascript` and NSPasteboard |
| Linux | `wl-paste` on Wayland, `xclip` on X11 — whichever is present |

ClipShot uses [sharp](https://sharp.pixelplumbing.com/) when an image needs
resizing, conversion or recompression. It writes a temporary file, then
moves it into place without replacing an existing file. In remote windows,
VS Code handles file access over the active connection.

[@kkdev92/vscode-ext-kit](https://github.com/kkdev92/vscode-ext-kit)
manages activation, settings, logging and shutdown, including cleanup of
temporary files and clipboard handles.

## Security and Privacy

- **Data flow.** ClipShot makes no network requests of its own and collects
  no telemetry. VS Code transfers images to a connected remote workspace.
  A receiving application may process or upload an image independently.
- **Terminal shortcut.** On activation, ClipShot can
  [update a User setting](terminal.md#terminal-shortcut) so the key reaches
  the extension in the integrated terminal.
- **Platform helpers.** Clipboard scripts use fixed source text. Temporary
  paths are passed through environment variables, and tools that take variable
  arguments receive argument arrays. The tools and their search path must be trusted.
- **Destinations.** ClipShot needs workspace trust. It checks resolved local
  paths against the workspace folder, or the saved document’s directory if
  no folder is open. Remote save directories cannot traverse symlinks below
  the workspace root. These checks do not provide an operating-system sandbox.
- **Temporary files.** Names use 16 random bytes. ClipShot attempts cleanup
  on success and failure.
- **Metadata.** ClipShot strips metadata from clipboard screenshots. A copied
  file saved unchanged can include its original metadata, including the time
  and location of a photo. Inspect it before sharing.
- **Size limits.** Raw inputs over 100 MB are rejected. The saved image must
  fit `clipshot.limits.maxFileSizeMB` after processing. The default is 10 MB.

CI builds a VSIX for each of the six supported targets, unpacks it, checks that
the `sharp` native binary that target needs is inside, and loads the module. The
x64 packages load with that binary. The ARM64 ones are built on x64 runners, which
can only load the fallback they carry; the one for Apple silicon is loaded on such
a Mac as well when `sharp` or the build scripts change.

For the full policy and for vulnerability reporting, see the [security section of the project guide](../PROJECT_GUIDE.md#security-and-private-reports).
