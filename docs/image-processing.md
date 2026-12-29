# Resize and convert images

[ClipShot](../README.md) · [All guides](README.md)

Try these settings with a 2400 × 1600 screenshot. Copy the image itself,
paste it with ClipShot into a saved Markdown file and open the new image
to check its dimensions. The expected result is **1200 × 800**. If it keeps
its original size, [check the output channel](troubleshooting.md#troubleshooting).

```json
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.preset": "compact"
}
```

![VS Code showing the saved image at 1200 × 800 after a compact resize](../images/resize-compact.png)

## Resizing

`clipshot.resize.mode` is `off` by default. Set it to `fit` and images are
scaled to fit within the bounds while keeping their aspect ratio. Images
already within the bounds keep their dimensions. A preset overrides the
custom bounds. Clear it with `null` before using either example below.

```jsonc
// Fit within a custom box
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.preset": null,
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
  "clipshot.resize.preset": null,
  "clipshot.resize.maxWidth": 800,
  "clipshot.resize.maxHeight": null
}
```

Choose the maximum size that keeps the text legible. The file size and any
downstream processing costs depend on the image and the receiving tool.

| Preset | Bounds | Typical use |
| --- | --- | --- |
| `compact` | 1200 × 1200 | A small screenshot. `ai-optimized` uses the same bounds |
| `standard` | 1568 × 1568 | A full window with medium-sized text |
| `detail` | 2576 × 2576 | Larger images with fine text |

```jsonc
{
  "clipshot.resize.mode": "fit",
  "clipshot.resize.preset": "standard"
}
```

## Output Format

Screenshots default to PNG. Copied image files have
[separate format rules](documents.md#image-files).

- For lossless WebP, set `clipshot.output.format` to `webp` and
  `clipshot.output.webpLossless` to `true`. This overrides the WebP quality setting.
- For PNG screenshots with few colors, `clipshot.output.pngPalette` can
  reduce file size by limiting the palette to 256 colors. Inspect gradients
  and photos for color changes.
- For JPEG or lossy WebP, adjust `clipshot.output.jpegQuality` or
  `clipshot.output.webpQuality`. Both default to `80`.

Resizing and conversion need the bundled `sharp` module. Check the saved file
before sharing it, especially if you need to remove metadata.
