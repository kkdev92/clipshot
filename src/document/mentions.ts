/**
 * Which images a text mentions
 *
 * By name only. A path can be relative to anything, and a name that is found in
 * the wrong place costs nothing but an image that stays.
 */

/** What a name can end in after a character that it shares with nothing else. */
const TAIL = /(?<![a-z0-9_.~-])[a-z0-9_.~-]*$/;

/** A character as a number: in JSON, and in two ways in markup. */
const NUMBERED = /\\u([0-9a-f]{4})|&#x([0-9a-f]{1,6});|&#([0-9]{1,7});/g;

/** A name without an extension, which LaTeX adds to it. */
const LATEX_NAME = /\{([^{}\r\n]*)\}/g;

/** Looks for the names of images in one text after the other. */
export class MentionSearch {
  /** The names no text has had so far, by what they end in. */
  private readonly missing = new Map<string, Set<string>>();
  private readonly extension: RegExp;
  private readonly longest: number;

  /** @param fileNames - Names of image files, each with its extension */
  constructor(fileNames: Iterable<string>) {
    const names = [...fileNames].map(comparable);
    for (const name of names) {
      const tail = tailOf(name);
      this.missing.set(tail, (this.missing.get(tail) ?? new Set()).add(name));
    }
    const extensions = new Set(names.map((name) => name.slice(name.lastIndexOf('.') + 1)));
    this.extension = new RegExp(`\\.(?:${[...extensions].map(escapeRegExp).join('|')})(?![a-z0-9])`, 'g');
    this.longest = Math.max(0, ...names.map((name) => name.length));
  }

  /** Whether every name has been found. */
  get isDone(): boolean {
    return this.missing.size === 0;
  }

  /** Whether one of the texts so far mentions the file. */
  has(fileName: string): boolean {
    const name = comparable(fileName);
    return this.missing.get(tailOf(name))?.has(name) !== true;
  }

  /** Takes note of the names in a text. */
  read(text: string): void {
    const written = comparable(text);
    const meant = unescape(written);
    this.search(written);
    if (meant !== written) {
      this.search(comparable(meant));
    }
    if (written.includes('\\include')) {
      this.searchLatex(written);
    }
  }

  private search(text: string): void {
    for (const { index, 0: extension } of text.matchAll(this.extension)) {
      const end = index + extension.length;
      // No further back than the longest name, or a file that is one long line
      // of such names would take forever
      const before = text.slice(Math.max(0, end - this.longest - 1), end);
      const tail = tailOf(before);
      for (const name of this.missing.get(tail) ?? []) {
        if (before.endsWith(name)) {
          this.found(tail, name);
        }
      }
    }
  }

  private searchLatex(text: string): void {
    const names = new Map(
      [...this.missing].flatMap(([tail, ends]) =>
        [...ends].map((name) => [name.slice(0, name.lastIndexOf('.')), [tail, name]] as const)
      )
    );
    for (const [, path = ''] of text.matchAll(LATEX_NAME)) {
      const match = names.get(path.slice(path.lastIndexOf('/') + 1).trim());
      if (match !== undefined) {
        this.found(...match);
      }
    }
  }

  private found(tail: string, name: string): void {
    const names = this.missing.get(tail);
    names?.delete(name);
    if (names?.size === 0) {
      this.missing.delete(tail);
    }
  }
}

function tailOf(name: string): string {
  return TAIL.exec(name)?.[0] ?? '';
}

/** Two spellings of one name are the same file on Windows and on macOS. */
function comparable(text: string): string {
  return text.normalize('NFC').toLowerCase();
}

/** Undoes what links and markup do to the characters of a name. */
function unescape(text: string): string {
  return text
    .replace(/(?:%[0-9a-f]{2})+/g, (escaped) => {
      try {
        return decodeURIComponent(escaped);
      } catch {
        return escaped;
      }
    })
    .replace(NUMBERED, (escaped, inJson?: string, inHex?: string, inDecimal = '') => {
      const hex = inJson ?? inHex;
      const code = hex === undefined ? Number(inDecimal) : parseInt(hex, 16);
      return code > 0x10ffff ? escaped : String.fromCodePoint(code);
    })
    // A line break or a tab in a string of a program is no part of a name
    .replace(/\\(?:([^a-z0-9\r\n])|[nrt])/g, (_escaped, character?: string) => character ?? ' ')
    .replace(/&amp;/g, '&');
}

export function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}
