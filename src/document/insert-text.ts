/**
 * The text that refers to an image, for the document it goes into
 */

import * as path from 'path';
import { pathToFileURL } from 'url';
import * as vscode from 'vscode';
import type { ExtensionConfig, ImageFile } from '../core/types';

/**
 * Resolve auto format based on language ID
 */
function resolveAutoFormat(languageId?: string): 'path' | 'markdown' | 'html' {
  switch (languageId) {
    case 'markdown':
      return 'markdown';
    case 'html':
      return 'html';
    default:
      return 'path';
  }
}

/**
 * The text to insert for an image
 *
 * @param image - The image file to refer to
 * @param insert - The `clipshot.insert.*` settings
 * @param document - Where the text goes. Markdown and HTML point at the image
 *   from there; without one, `auto` means the plain path
 */
export function formatReference(
  image: ImageFile,
  insert: ExtensionConfig['insert'],
  document?: vscode.TextDocument
): string {
  const alt = insert.altSource === 'filename' ? image.fileName : insert.altLiteral;
  const format = insert.format === 'auto' ? resolveAutoFormat(document?.languageId) : insert.format;

  switch (format) {
    case 'markdown':
      return `![${escapeMarkdownText(alt)}](${linkTarget(image, documentPathOf(document))})`;
    case 'html': {
      const src = linkTarget(image, documentPathOf(document));
      return `<img src="${escapeHtmlAttribute(src)}" alt="${escapeHtmlAttribute(alt)}" />`;
    }
    case 'path':
    default:
      return image.relativePath;
  }
}

/**
 * The file that a document is, or is a part of
 *
 * Each cell of a notebook is a document with an address of its own. A link in
 * it is resolved against the notebook, and the notebook is what belongs to a
 * workspace folder.
 */
export function fileUriOf(document: vscode.TextDocument): vscode.Uri {
  if (document.uri.scheme !== 'vscode-notebook-cell') {
    return document.uri;
  }
  const notebook = vscode.workspace.notebookDocuments.find((candidate) =>
    candidate.getCells().some((cell) => cell.document === document)
  );
  return notebook?.uri ?? document.uri;
}

/**
 * The path of the document being pasted into, when it is a file on disk
 *
 * An untitled document has no folder to be relative to, and one that is not a
 * file — a Git revision, the user settings — is not where the reference will
 * be read.
 */
function documentPathOf(document: vscode.TextDocument | undefined): string | undefined {
  if (document === undefined || document.isUntitled) {
    return undefined;
  }
  // A remote workspace's files are paths on the remote machine, like the
  // workspace folder the image is saved under
  const uri = fileUriOf(document);
  return uri.scheme === 'file' || uri.scheme === 'vscode-remote' ? uri.fsPath : undefined;
}

/**
 * Where a Markdown or HTML reference points to reach the image
 *
 * Relative to the document, which is what such a link is resolved against: a
 * path from the workspace root breaks in any file below the root. Without a
 * document on disk there is only the workspace-relative path. Between two
 * Windows drives there is no relative path at all, so the link is a file URL.
 */
function linkTarget(image: ImageFile, documentPath: string | undefined): string {
  if (documentPath === undefined) {
    return encodeLinkPath(image.relativePath);
  }

  const relative = path.relative(path.dirname(documentPath), image.absolutePath);
  if (path.isAbsolute(relative)) {
    return pathToFileURL(image.absolutePath).href;
  }

  const posix = relative.split(path.sep).join('/');
  return encodeLinkPath(posix.startsWith('../') ? posix : `./${posix}`);
}

/**
 * Percent-encode what a link cannot carry as it is
 *
 * Whitespace and control characters end a Markdown link destination, and so
 * does a parenthesis without its pair; `<` and `>` delimit one, `&` starts a
 * character reference, and `%`, `#` and `?` would be read as an escape, a
 * fragment and a query. Everything else, non-ASCII included, is left readable.
 */
function encodeLinkPath(linkPath: string): string {
  return linkPath.replace(/[\s\p{Cc}%#?()<>&]/gu, (character) => {
    switch (character) {
      case '(':
        return '%28';
      case ')':
        return '%29';
      default:
        return encodeURIComponent(character);
    }
  });
}

/**
 * Escape Markdown link text: the brackets that would end it early, and the
 * backslash that escapes them. Other punctuation cannot break the image, and
 * escaping it would scatter backslashes through every file name.
 */
function escapeMarkdownText(text: string): string {
  return text.replace(/[\\[\]]/g, '\\$&');
}

/**
 * Escape a value for an HTML attribute in double quotes
 */
function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
