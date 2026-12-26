/**
 * What is around the place where an image is pasted
 */

import type * as vscode from 'vscode';

/** Where the text for an image goes. A terminal has neither of the two. */
export interface InsertPlace {
  readonly document?: vscode.TextDocument | undefined;
  /** What is selected, or where the cursor is. Left out when there are several. */
  readonly range?: vscode.Range | undefined;
}

/** The line of the place, without what is selected, and the lines next to it. */
export interface Surroundings {
  readonly before: string;
  readonly after: string;
  readonly previousLine: string;
  readonly nextLine: string;
}

export function surroundingsOf({ document, range }: InsertPlace): Surroundings {
  if (document === undefined || range === undefined) {
    return { before: '', after: '', previousLine: '', nextLine: '' };
  }
  const { start, end } = range;
  const line = (index: number): string =>
    index >= 0 && index < document.lineCount ? document.lineAt(index).text : '';
  return {
    before: line(start.line).slice(0, start.character),
    after: line(end.line).slice(end.character),
    previousLine: line(start.line - 1),
    nextLine: line(end.line + 1),
  };
}

/** More than that is a passage of the document, and does not describe an image. */
const LONGEST_ALT = 500;

const MARKDOWN_IMAGE = /^!\[((?:\\.|[^\\\]])*)\]\(.*\)$/;
const HTML_IMAGE = /^<img\s(?:.*\s)?alt=(["'])(.*?)\1.*>$/i;

/** An image in one of the other formats, a tag, an address, or a path. */
const REFERENCE =
  /^(?:image::?\S|\.\.\s|\\includegraphics\b|#?image\(|<.*>$|(?:\.{0,2}|~)[\\/])|:\/\/|\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico|tiff?)$/i;

/**
 * The alternative text in what is selected, which the image takes the place of
 *
 * A few selected words describe the image. An image that is selected gives its
 * own text to the new one. And what only names a file says nothing about it.
 */
export function selectedAlt({ document, range }: InsertPlace): string | undefined {
  if (document === undefined || range === undefined || !range.isSingleLine) {
    return undefined;
  }
  const text = document.getText(range).trim();
  if (text === '' || text.length > LONGEST_ALT) {
    return undefined;
  }
  const markdown = MARKDOWN_IMAGE.exec(text)?.[1];
  if (markdown !== undefined) {
    return markdown.replace(/\\([\\[\]|])/g, '$1');
  }
  const html = HTML_IMAGE.exec(text)?.[2];
  if (html !== undefined) {
    return html
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
  }
  return REFERENCE.test(text) ? undefined : text;
}
