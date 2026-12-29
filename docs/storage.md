# Organize and remove screenshots

[ClipShot](../README.md) · [All guides](README.md)

Choose where files belong before sharing a workspace. Review every proposed deletion, especially in remote folders.

## Where Images Are Saved

The default destination is `.clipshot/` inside your workspace folder.
Set `clipshot.saveDirectory` to change the folder and
`clipshot.fileName.pattern` to change the generated name.
[Terminal screenshots](terminal.md#in-the-terminal) can use a separate directory.

| Variable | Meaning | In the directory | In the name |
| --- | --- | --- | --- |
| `${documentRelativeDirName}` | Folder of the document, from the workspace folder | Yes | No |
| `${documentBaseName}` | Name of the document, without its extension | Yes | Yes |
| `${documentFileName}` | Name of the document | Yes | Yes |
| `${documentExtName}` | Extension of the document | Yes | Yes |
| `${yyyy}`, `${MM}`, `${dd}` | Year, month and day | Yes | Yes |
| `${HH}`, `${mm}`, `${ss}` | Hour, minute and second | Yes | Yes |
| `${seq3}` | Sequence number, `clipshot.fileName.sequenceDigits` wide | No | Yes |

The document variables follow the names in `markdown.copyFiles.destination`.
In a terminal or an unsaved document, empty directory segments are omitted
and the file name uses `image` for missing document values.

You can override the folder per workspace folder or language.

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

## Taking a Paste Back

**Editor Undo** restores the text and leaves the saved file in place.

**Undo in the paste notification** also attempts to remove files created
by the paste. If the destination has no trash, removal can be permanent.
Check for references in other documents first. This action checks the
original document, not the entire workspace.

- If the pasted text can be identified, ClipShot restores what it replaced.
  It keeps a file still mentioned in the same document.
- If you changed the reference but it still mentions the file, ClipShot
  leaves it alone. If the document no longer mentions it, ClipShot can ask
  whether to remove the file.
- If moving to the trash fails, ClipShot checks that the file still matches
  the saved image before deleting it permanently.

## Finding Unused Images

Removing a reference or pasting a path into a terminal can leave an image
behind. Run **ClipShot: Find Unused Images** in the Command Palette.
The list shows candidate images in ClipShot’s save locations, newest first,
with file sizes and dates. Use the eye button to preview a candidate.

Review the exclusions below before selecting images. ClipShot skips symbolic
links and rechecks for replacements or references before removal. It tries
the trash first and asks before permanent deletion if no trash is available.

![The list of unused images, with two of them chosen and one shown behind it](../images/find-unused-images.png)

ClipShot looks for the file name in text, including open unsaved documents.
Even a different path with the same name can count as a reference. Check
for references that the scan can miss.

- `node_modules`, `.git` and files hidden by `files.exclude`
- Files over 20 MB or files that could not be read
- Non-ASCII names in files whose encoding VS Code could not identify
- Binary documents such as PDFs or Word files
- Other branches and files outside the workspace

Check the unreadable file count and, where appropriate, the VS Code
`files.encoding` and `files.autoGuessEncoding` settings.
