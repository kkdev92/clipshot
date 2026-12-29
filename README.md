# ClipShot

<a name="features"></a><a name="why-clipshot"></a>

**Paste a screenshot and keep writing.**

Press **Ctrl+Shift+V** (Cmd+Shift+V on macOS). ClipShot saves the image in
your VS Code workspace and inserts a link in Markdown or a path in the terminal.

[![VS Code Marketplace](https://badgen.net/vs-marketplace/v/kkdev92.clipshot)](https://marketplace.visualstudio.com/items?itemName=kkdev92.clipshot)
[![CI](https://github.com/kkdev92/clipshot/actions/workflows/ci.yml/badge.svg)](https://github.com/kkdev92/clipshot/actions/workflows/ci.yml)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/14051/badge)](https://www.bestpractices.dev/projects/14051)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

<a name="install-from-vs-code-marketplace-recommended"></a><a name="table-of-contents"></a>

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=kkdev92.clipshot) · [Settings](docs/configuration.md) · [Troubleshooting](docs/troubleshooting.md)

![Two screenshots are pasted into Markdown release notes with Ctrl+Shift+V, and appear in the preview beside them](images/paste-into-markdown.gif)

<a name="installation"></a>
<a name="alternative-text"></a><a name="image-files"></a>

## Quick Start

Use VS Code 1.147 or later with a trusted folder. On activation, ClipShot tries
to register its terminal shortcut in User settings. You can [opt out before
activation](https://github.com/kkdev92/clipshot/blob/HEAD/docs/terminal.md#terminal-shortcut). In remote windows VS Code transfers
saved images to the workspace. [Copied files can retain metadata](docs/implementation.md).

1. Save `notes.md` at the root of your workspace and type `Checkout summary`.
2. Copy a screenshot to the clipboard, then select those two words in the editor.
3. Press **Ctrl+Shift+V** (**Cmd+Shift+V** on macOS) or run **ClipShot: Paste Image**.

Look for a new file in `.clipshot/`. ClipShot replaces the selection with a
relative link and uses the selected text as its alt text. The name includes a
timestamp and sequence number. For example, you might see
<code>![Checkout summary]&#40;./.clipshot/image_20261228_101530_001.png)</code>.

![Selected text becomes the alt text of a pasted Markdown image](images/selection-alt.gif)

<a name="in-the-terminal"></a>

## Paste into the terminal

Copy the screenshot itself, focus the integrated terminal and press the
same shortcut. In a shell, ClipShot types the saved path without a newline.
Review the path before pressing Enter. On Linux, terminal paste needs
`wl-clipboard` on Wayland or `xclip` on X11.

![A screenshot path appears in the terminal and the prompt stays open](images/paste-into-terminal.gif)

When VS Code recognizes a supported command-line AI tool, ClipShot pastes the
absolute path so the tool can pick up the image. Attachment behavior depends
on the tool. [Choose how paths are delivered](docs/terminal.md).

<a name="usage"></a>
<a name="where-the-path-goes"></a>
<a name="using-another-shortcut"></a><a name="how-it-works"></a>

## What does the shortcut do?

| Focus | With a screenshot | Without an image |
| --- | --- | --- |
| Markdown editor | Save and insert a relative image link | Open the Markdown preview |
| Other text editor | Insert a reference for that language or a path | Paste text |
| Integrated terminal | Insert the saved path without a newline | Use normal terminal paste |

Use regular paste for text. In Markdown, run **Markdown: Open Preview** directly
if you want to preview a document while an image is on the clipboard.

<a name="configuration"></a>
<a name="where-images-are-saved"></a>
<a name="a-template-of-your-own"></a>

## Keep documentation images separate

Give screenshots for a terminal session their own folder. For example,
add this to your workspace settings.

```jsonc
{
  "clipshot.saveDirectory": "docs/images",
  "clipshot.terminal.saveDirectory": ".clipshot"
}
```

If your AI tool skips ignored files, keep its screenshots in a folder it can read.
To change the inserted text, [define a template](https://github.com/kkdev92/clipshot/blob/HEAD/docs/documents.md#a-template-of-your-own).

<a name="finding-unused-images"></a>
<a name="taking-a-paste-back"></a>
<a name="resizing"></a><a name="output-format"></a>

## Editing and cleanup

- Editor Undo leaves the image in place. The **Undo** button in the paste
  notification can also remove the saved file. **This can be permanent if
  the location has no trash.** [Review the undo behavior](https://github.com/kkdev92/clipshot/blob/HEAD/docs/storage.md#taking-a-paste-back).
- Run **ClipShot: Find Unused Images** to [review possible leftovers](https://github.com/kkdev92/clipshot/blob/HEAD/docs/storage.md#finding-unused-images).
  Check the results before removing anything. Files outside the workspace and
  excluded files may still refer to an image.
- Use a [resize preset](docs/image-processing.md) to reduce large screenshots.

<a name="known-limitations"></a>
<a name="security-and-privacy"></a>
<a name="platform-requirements"></a>
<a name="troubleshooting"></a>
<a name="any-platform"></a><a name="in-a-remote-window"></a>
<a name="windows"></a><a name="macos"></a><a name="linux"></a>

## Requirements and guides

ClipShot makes no network requests of its own. For terminal paste in WSL,
containers or SSH sessions, [install ClipShot locally](docs/remote-development.md).

[Document formats](docs/documents.md) · [Platform requirements](https://github.com/kkdev92/clipshot/blob/HEAD/docs/troubleshooting.md#platform-requirements) · [Troubleshooting](docs/troubleshooting.md) · [Privacy](https://github.com/kkdev92/clipshot/blob/HEAD/docs/implementation.md#security-and-privacy) · [All guides](docs/README.md)

<a name="contributing"></a>
<a name="support--maintenance-policy"></a><a name="build-from-source-for-contributors"></a><a name="changelog"></a>

## Help and contributions

Read the [project guide](PROJECT_GUIDE.md) before opening an issue or working on a change.
It covers [bug reports](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md#reporting-a-problem), [development](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md#development-instructions) and [verification](https://github.com/kkdev92/clipshot/blob/HEAD/PROJECT_GUIDE.md#verifying-a-change).
Report vulnerabilities [privately](SECURITY.md).

[Changes](CHANGELOG.md) · [Contributing](https://github.com/kkdev92/.github/blob/main/CONTRIBUTING.md) · [Best-effort support](https://github.com/kkdev92/.github/blob/main/SUPPORT.md)

<a name="acknowledgments"></a>

## License

[MIT](LICENSE) · [Third-party licenses](THIRD_PARTY_LICENSES.md)

Built with [sharp](https://sharp.pixelplumbing.com/), libvips and
[VS Code Ext Kit](https://github.com/kkdev92/vscode-ext-kit).
On macOS ClipShot can also use [pngpaste](https://github.com/jcsalterego/pngpaste).
