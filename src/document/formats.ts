/**
 * How each kind of document refers to an image
 */

import type { ReferenceFormat } from '../core/types';
import type { Surroundings } from './place';

/** A piece of the text for an image. */
export interface TextPart {
  readonly text: string;
  /** Where the alternative text of the image starts and ends in it, if it is there. */
  readonly alt?: readonly [start: number, end: number];
}

/** The way to an image from the document that refers to it. */
export interface ImagePath {
  readonly path: string;
  /** The same as a link: with `%20` for a space. */
  readonly url: string;
}

interface Content {
  /** The path, written with `pathIn` of the format. */
  readonly path: string;
  readonly alt: string;
  /** Whether that is, or is going to be, more than the name of the file. */
  readonly isAltWanted: boolean;
  /** Whether the reference is a paragraph of its own. */
  readonly isAlone: boolean;
}

interface Format {
  /** What is in front of the path in a reference that has been started already. */
  readonly beforePath: RegExp;
  readonly pathIn: (image: ImagePath) => string;
  readonly reference: (content: Content) => TextPart;
  /** Whether a reference cannot be anything but a paragraph of its own. */
  readonly isParagraph?: true;
}

export const FORMATS: Readonly<Record<ReferenceFormat, Format>> = {
  markdown: {
    beforePath: /\]\(<?$/,
    pathIn: ({ url }) => url,
    reference: ({ path, alt }) => withAlt('![', escapeMarkdownText(alt), `](${path})`),
  },
  html: {
    beforePath: /\bsrc\s*=\s*["']$/i,
    pathIn: ({ url }) => escapeHtmlAttribute(url),
    reference: ({ path, alt }) =>
      withAlt(`<img src="${path}" alt="`, escapeHtmlAttribute(alt), '" />'),
  },
  asciidoc: {
    beforePath: /\bimage::?$/,
    pathIn: ({ path }) => path.replace(/[[\]]/g, encodeURIComponent),
    reference: ({ path, alt, isAlone }) =>
      isAlone
        ? withAlt(`image::${path}[`, quoteAsciidoc(alt), ']')
        : withAlt(`image:${path}[`, escapeAsciidoc(quoteAsciidoc(alt), ']'), ']'),
  },
  restructuredtext: {
    beforePath: /\b(?:image|figure)::\s+$/,
    pathIn: ({ path }) => path.replace(/\s/g, '\\$&'),
    reference: ({ path, alt, isAltWanted }) =>
      alt === '' && !isAltWanted
        ? { text: `.. image:: ${path}` }
        : withAlt(`.. image:: ${path}\n   :alt: `, alt, ''),
    isParagraph: true,
  },
  latex: {
    beforePath: /\\includegraphics\*?(?:\[[^\]]*\])?\{$/,
    pathIn: ({ path }) => path,
    // LaTeX before the end of 2021 does not have the key, and stops at it
    reference: ({ path, alt, isAltWanted }) =>
      isAltWanted
        ? withAlt('\\includegraphics[alt={', alt, `}]{${path}}`)
        : { text: `\\includegraphics{${path}}` },
  },
  typst: {
    beforePath: /\bimage\(\s*"$/,
    pathIn: ({ path }) => escapeTypst(path),
    reference: ({ path, alt }) => withAlt(`#image("${path}", alt: "`, escapeTypst(alt), '")'),
  },
};

/** What `auto` means in a document, by the name VS Code has for its language. */
export const FORMAT_OF_LANGUAGE: ReadonlyMap<string, ReferenceFormat> = new Map([
  ['markdown', 'markdown'],
  ['mdx', 'markdown'],
  ['quarto', 'markdown'],
  ['rmd', 'markdown'],
  // Files for the chat of VS Code, which are Markdown
  ['prompt', 'markdown'],
  ['instructions', 'markdown'],
  ['chatagent', 'markdown'],
  ['skill', 'markdown'],
  ['html', 'html'],
  ['asciidoc', 'asciidoc'],
  ['restructuredtext', 'restructuredtext'],
  ['latex', 'latex'],
  ['tex', 'latex'],
  ['typst', 'typst'],
]);

/** @returns undefined for code, and whatever else gets the path alone */
export function formatOfLanguage(languageId: string | undefined): ReferenceFormat | undefined {
  return FORMAT_OF_LANGUAGE.get(languageId ?? '');
}

/**
 * The format of a reference in which only the path is missing
 *
 * Somebody who has typed `![Overview](` wants the path there and nothing else.
 */
export function formatOfStartedReference(
  languageId: string | undefined,
  { before }: Surroundings
): ReferenceFormat | undefined {
  const own = formatOfLanguage(languageId);
  if (own === undefined) {
    return undefined;
  }
  // HTML can be in a Markdown document as well
  const candidates: readonly ReferenceFormat[] = own === 'markdown' ? [own, 'html'] : [own];
  const end = before.slice(-200);
  return candidates.find((format) => FORMATS[format].beforePath.test(end));
}

export function withAlt(before: string, alt: string, after: string): TextPart {
  return { text: before + alt + after, alt: [before.length, before.length + alt.length] };
}

/**
 * Escape Markdown link text: the brackets that would end it early, the bar that
 * would end the cell of a table, and the backslash that escapes them. Other
 * punctuation cannot break the image, and escaping it would scatter backslashes
 * through every file name.
 */
function escapeMarkdownText(text: string): string {
  return text.replace(/[\\[\]|]/g, '\\$&');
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

/**
 * Without quotes around it, the text would end at a comma, or after the words in
 * single quotes that it starts with.
 */
function quoteAsciidoc(text: string): string {
  return /[,="]|^\s*'/.test(text) ? `"${escapeAsciidoc(text, '"')}"` : text;
}

/**
 * Escape the character that ends a text in AsciiDoc
 *
 * A backslash is an ordinary character there, except in front of that one, so it
 * is not doubled. At the end of the text a space goes after it, or it would
 * escape the character that is meant to end the text.
 */
function escapeAsciidoc(text: string, end: '"' | ']'): string {
  const escaped = text.replaceAll(end, `\\${end}`);
  return escaped.endsWith('\\') ? `${escaped} ` : escaped;
}

function escapeTypst(text: string): string {
  return text.replace(/[\\"]/g, '\\$&');
}
