/**
 * The text that refers to an image, for the document it goes into
 */

import { pathToFileURL } from 'url';
import * as vscode from 'vscode';
import type { ExtensionConfig, ImageDimensions, ImageFile } from '../core/types';
import { areOnOneMachine, fromHere, relativePath } from '../image/image-file';
import { fillIn } from '../image/variables';
import {
  FORMATS,
  formatOfLanguage,
  formatOfStartedReference,
  withAlt,
  type ImagePath,
  type TextPart,
} from './formats';
import { selectedAlt, surroundingsOf, type InsertPlace } from './place';

type InsertSettings = ExtensionConfig['insert'];

/** An image file, with its size where that is known. */
export interface MeasuredImage extends ImageFile {
  readonly dimensions?: ImageDimensions | null;
}

/** What goes into a document. */
export interface Insertion {
  readonly text: string;
  /** The same, with the alternative text selected. Only there if it is to be. */
  readonly snippet?: vscode.SnippetString;
}

/**
 * The text to insert for images, one to a line
 *
 * @param images - The image files to refer to
 * @param insert - The `clipshot.insert.*` settings
 * @param place - Where the text goes. A reference points at the image from the
 *   document there; without one, `auto` means the plain path
 */
export function referTo(
  images: readonly MeasuredImage[],
  insert: InsertSettings,
  place: InsertPlace = {}
): Insertion {
  const { document } = place;
  const around = surroundingsOf(place);
  const language = document?.languageId;

  const started = formatOfStartedReference(language, around);
  if (started !== undefined && images.length === 1) {
    const { pathIn } = FORMATS[started];
    const path = images.map((image) => pathIn(pathFrom(document, image))).join('');
    // The references of ClipShot have double quotes, and an apostrophe is fine there
    const isInSingleQuotes = started === 'html' && around.before.endsWith("'");
    return { text: isInSingleQuotes ? path.replaceAll("'", '&#39;') : path };
  }

  const template = document === undefined ? null : insert.template;
  const format = insert.format === 'auto' ? formatOfLanguage(language) : insert.format;
  // One text cannot describe several images
  const selected = images.length === 1 ? selectedAlt(place) : undefined;
  const isAltWanted = selected !== undefined || insert.selectAlt;
  const isAlone = isBlank(around.before + around.after) && isBlank(around.previousLine);

  const parts = images.flatMap((image, index): TextPart[] => {
    const alt = selected ?? (insert.altSource === 'filename' ? image.fileName : insert.altLiteral);
    const way = pathFrom(document, image);
    const reference =
      template !== null
        ? fillTemplate(template, image, way, alt)
        : format === undefined || format === 'path'
          ? { text: image.relativePath }
          : FORMATS[format].reference({
              path: FORMATS[format].pathIn(way),
              alt,
              isAltWanted,
              isAlone,
            });
    return index === 0 ? [reference] : [{ text: '\n' }, reference];
  });
  if (
    template === null &&
    format !== undefined &&
    format !== 'path' &&
    FORMATS[format].isParagraph === true
  ) {
    parts.unshift({ text: paragraphBreak(around.before, around.previousLine) });
    parts.push({ text: paragraphBreak(around.after, around.nextLine) });
  }

  const text = parts.map((part) => part.text).join('');
  // Words that were selected are the ones that are meant
  return insert.selectAlt && selected === undefined && parts.some(({ alt }) => alt !== undefined)
    ? { text, snippet: toSnippet(parts) }
    : { text };
}

/** The line breaks that make an empty line between a paragraph and its neighbor. */
function paragraphBreak(restOfLine: string, nextLine: string): string {
  if (!isBlank(restOfLine)) {
    return '\n\n';
  }
  return isBlank(nextLine) ? '' : '\n';
}

function isBlank(text: string): boolean {
  return text.trim() === '';
}

/** Whether a template asks for the size of the image. */
export function needsDimensions({ template }: InsertSettings): boolean {
  return template !== null && /\$\{(?:width|height)\}/.test(template);
}

function fillTemplate(
  template: string,
  image: MeasuredImage,
  way: ImagePath,
  alt: string
): TextPart {
  const values = {
    ...way,
    alt,
    workspacePath: image.relativePath,
    fileName: image.fileName,
    width: String(image.dimensions?.width ?? ''),
    height: String(image.dimensions?.height ?? ''),
  };
  const at = template.indexOf('${alt}');
  return at < 0
    ? { text: fillIn(template, values) }
    : withAlt(
        fillIn(template.slice(0, at), values),
        alt,
        fillIn(template.slice(at + '${alt}'.length), values)
      );
}

/** The Tab key goes on to the alternative text of the next image, and then to the end. */
function toSnippet(parts: readonly TextPart[]): vscode.SnippetString {
  const snippet = new vscode.SnippetString();
  for (const { text, alt } of parts) {
    if (alt === undefined) {
      snippet.appendText(text);
      continue;
    }
    snippet.appendText(text.slice(0, alt[0]));
    snippet.appendPlaceholder(text.slice(...alt));
    snippet.appendText(text.slice(alt[1]));
  }
  return snippet;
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

/** The file that a document has been saved to, or the notebook that it is in. */
export function savedFileOf(document: vscode.TextDocument | undefined): vscode.Uri | undefined {
  const file = document === undefined || document.isUntitled ? undefined : fileUriOf(document);
  return file?.scheme === 'untitled' ? undefined : file;
}

/**
 * The way to an image from a document
 *
 * Relative to the document, which is what a reference is resolved against: a
 * path from the workspace root breaks in any file below the root. Between two
 * Windows drives there is no relative path at all, so it is the full one, and
 * a file URL as a link.
 *
 * Not every document is a file next to which the image can be found. An
 * untitled one has no folder yet, a Git revision or the user settings are not
 * where the reference will be read, and a file of this machine is out of reach
 * of an image on a remote one. The workspace-relative path is all there is then.
 */
function pathFrom(document: vscode.TextDocument | undefined, image: ImageFile): ImagePath {
  const from = savedFileOf(document);
  if (from === undefined || !areOnOneMachine(from, image.uri)) {
    return { path: image.relativePath, url: encodeLinkPath(image.relativePath) };
  }

  const relative = relativePath(vscode.Uri.joinPath(from, '..'), image.uri);
  if (relative !== undefined) {
    const path = fromHere(relative);
    return { path, url: encodeLinkPath(path) };
  }
  return {
    path: image.absolutePath.replace(/\\/g, '/'),
    url:
      image.uri.scheme === 'file'
        ? encodeFileUrl(pathToFileURL(image.absolutePath))
        : encodeFileUrl(pathToFileURL(image.uri.path, { windows: false })),
  };
}

/**
 * Percent-encode what a link cannot carry as it is
 *
 * Whitespace and control characters end a Markdown link destination, and so
 * does a parenthesis without its pair; `<` and `>` delimit one, `|` ends the
 * cell of a table, `&` starts a character reference, and `%`, `#` and `?` would
 * be read as an escape, a fragment and a query. Everything else, non-ASCII
 * included, is left readable.
 */
function encodeLinkPath(linkPath: string): string {
  return linkPath.replace(/[\s\p{Cc}%#?()<>&|]/gu, percentEncode);
}

/** A URL is encoded already, but not what only Markdown has a meaning for. */
function encodeFileUrl({ href }: URL): string {
  return href.replace(/[()&|]/g, percentEncode);
}

function percentEncode(character: string): string {
  switch (character) {
    case '(':
      return '%28';
    case ')':
      return '%29';
    default:
      return encodeURIComponent(character);
  }
}
