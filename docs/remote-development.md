# Use a remote workspace

[ClipShot](../README.md) · [All guides](README.md)

Install ClipShot on your computer before pasting into a trusted WSL,
Dev Container or SSH workspace. In the Extensions view, choose
**Install Locally** if you have only installed it on the remote host.

## In a Remote Window

1. Copy a test screenshot on your computer.
2. In the remote window, place the cursor in a saved Markdown file and
   press **Ctrl+Shift+V** (**Cmd+Shift+V** on macOS).
3. Check the new reference and the image in the remote workspace.
   Try the same shortcut in the integrated terminal to see a path on that host.

VS Code transfers the image over its existing connection to the remote
workspace. The local clipboard stays on your computer. With a remote-only
installation, VS Code can still supply an image during an editor paste.
The extension on the remote host cannot read your local clipboard for
[terminal paste](terminal.md).

ClipShot refuses a remote destination reached through a symbolic link
below the workspace root. **Undo** in the notification can permanently
remove the saved image if the destination has no trash.
[Review cleanup behavior](storage.md#taking-a-paste-back).
