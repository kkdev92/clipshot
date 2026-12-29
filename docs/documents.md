# Write an image reference

[ClipShot](../README.md) · [All guides](README.md)

With `clipshot.insert.format` set to `auto`, the language shown in VS Code’s
status bar determines the reference format.

| Document | Reference |
| --- | --- |
| Markdown, MDX, Quarto, R Markdown, and prompt or instruction files | <code>![alt]&#40;path)</code> |
| HTML | <code>&lt;img src="path" alt="alt" /></code> |
| AsciiDoc | `image::path[alt]` on a line of its own, `image:path[alt]` within one |
| reStructuredText | An `image` directive, with `:alt:` |
| LaTeX | `\includegraphics{path}` |
| Typst | `#image("path", alt: "alt")` |
| Anything else | The path alone |

For AsciiDoc, MDX, Quarto and Typst, install an extension that provides
the language. To force a format, set `clipshot.insert.format` to `path`,
`markdown`, `html`, `asciidoc`, `restructuredtext`, `latex` or `typst`.

References use a path relative to the saved document or notebook where
possible. Plain paths in the editor are relative to the workspace folder.
Markdown and HTML links percent-encode characters such as spaces,
parentheses and `#`. [Terminal paths](terminal.md#in-the-terminal) depend
on the shell’s current folder.

If you have typed the beginning of a reference already, as in
<code>![Overview]&#40;</code>, only the path is inserted.

## Alternative Text

By default, ClipShot uses the file name. Set `clipshot.insert.altSource` to
`literal` to use `clipshot.insert.altLiteral`.

- **Before pasting**, select a short description on one line, such as
  `Checkout summary`. For one selection and one image, this overrides the
  default. ClipShot ignores long selections (over 500 UTF-16 code units)
  and text that looks like a path or URL.
- **After pasting**, use `clipshot.insert.selectAlt` to select the generated
  alt text when you did not supply a description. Edit it and press Tab to
  move to the next placeholder or the end of the reference.

Replacing a selected Markdown image or HTML image tag can preserve its
existing alt text. For LaTeX, ClipShot adds alt text only when you request
it through a selection or `clipshot.insert.selectAlt`. Older LaTeX versions
may reject that option.

## A Template of Your Own

Use `clipshot.insert.template` for a custom reference. Scope the template
to one language to avoid inserting the same markup everywhere.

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

## Image Files

Copy one or more image files in your file manager or VS Code Explorer
and paste into an editor with `editor.pasteAs.enabled` on. Each file gets
its own line. [Terminal paste](terminal.md) needs the image itself.

- **Already in the workspace.** ClipShot links to the file in place.
- **Outside the workspace.** ClipShot saves a copy in `clipshot.saveDirectory`.
  The default `png` setting preserves the original format of most copied files.
  Choose JPEG or WebP to request conversion, or [set size limits](image-processing.md)
  to shrink larger images.
- **Format exceptions.** Copied GIF, SVG, BMP and ICO files bypass conversion
  and resizing. TIFF needs conversion.

A file copied unchanged can still carry location and time metadata.
[Review what gets saved](implementation.md#security-and-privacy).
