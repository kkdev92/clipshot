# Settings reference

[ClipShot](../README.md) · [All guides](README.md)

Search for `clipshot` in the Settings editor. Use the settings below to change how a paste is saved, formatted or delivered.

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `clipshot.enabled` | `true` | Enable or disable the extension. While it is off, the shortcut is VS Code's own |
| `clipshot.logLevel` | `info` | Floor for the *ClipShot* output channel. VS Code's own log level applies first — see [Troubleshooting](troubleshooting.md#troubleshooting) |
| `clipshot.saveDirectory` | `.clipshot` | Where images go, from the workspace folder — see [Where Images Are Saved](storage.md#where-images-are-saved) |
| `clipshot.fileName.pattern` | `image_${yyyy}${MM}${dd}_${HH}${mm}${ss}_${seq3}` | Name of an image, without the extension |
| `clipshot.fileName.sequenceDigits` | `3` | Width of `${seq3}`, 1–6 |
| `clipshot.output.format` | `png` | `png` / `jpeg` / `webp`. With `png`, an image *file* keeps its own format — see [Image Files](documents.md#image-files) |
| `clipshot.output.jpegQuality` | `80` | JPEG quality, 1–100 |
| `clipshot.output.webpQuality` | `80` | WebP quality, 1–100 |
| `clipshot.output.webpLossless` | `false` | Save WebP without any loss. `webpQuality` is not used then |
| `clipshot.output.pngPalette` | `false` | Save PNG with 256 colors at most, where that makes the file smaller |
| `clipshot.resize.mode` | `off` | `off` / `fit` |
| `clipshot.resize.maxWidth` | `1200` | Width bound in pixels, 1–16384, or `null` for no limit |
| `clipshot.resize.maxHeight` | `1200` | Height bound in pixels, 1–16384, or `null` for no limit |
| `clipshot.resize.preset` | `null` | `compact` / `standard` / `detail` / `ai-optimized`, in place of both bounds — see [Resizing](image-processing.md#resizing) |
| `clipshot.insert.format` | `auto` | `auto` / `path` / `markdown` / `html` / `asciidoc` / `restructuredtext` / `latex` / `typst` |
| `clipshot.insert.template` | *(empty)* | Text of your own to insert — see [A Template of Your Own](documents.md#a-template-of-your-own) |
| `clipshot.insert.altSource` | `filename` | `filename` / `literal` |
| `clipshot.insert.altLiteral` | `image` | Alternative text when `altSource` is `literal` |
| `clipshot.insert.selectAlt` | `false` | Select the alternative text after a paste, to type over it |
| `clipshot.limits.maxFileSizeMB` | `10` | Largest image to save, 1–100 MB, after resizing and conversion |
| `clipshot.notifications.level` | `all` | `all` / `errors` / `none` |
| `clipshot.terminal.registerShortcut` | `true` | Try to register `clipshot.pasteImage` in User settings on activation. [Disabling this later leaves existing entries in place](terminal.md#terminal-shortcut) |
| `clipshot.terminal.target` | `terminal` | Where the path goes with a terminal focused: `terminal` puts it in, `clipboard` leaves it for `Ctrl+V` |
| `clipshot.terminal.delivery` | `auto` | `auto` / `type` / `paste` — see [In the Terminal](terminal.md#in-the-terminal) |
| `clipshot.terminal.saveDirectory` | *(empty)* | Where images go that you paste into the terminal. Empty for `clipshot.saveDirectory` |

Numeric values are clamped to their documented range. For example, a
`jpegQuality` of `200` becomes `100`. Check **Output → ClipShot** for warnings.

Each of these can be set for a workspace folder, and for a language, as in
`"[markdown]": { … }`.
