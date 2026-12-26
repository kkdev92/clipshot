/**
 * Which images a text mentions
 *
 * By name only. A path can be relative to anything, and a name that is found in
 * the wrong place costs nothing but an image that stays.
 */

/** What a name can end in after a character that it shares with nothing else. */
const TAIL = /(?<![a-z0-9_.~-])[a-z0-9_.~-]*$/;

/** A character that is written with a backslash, in a program, in JSON or in Markdown. */
const ESCAPED = /\\(?:u([0-9a-f]{4})|([^a-z0-9\r\n])|[nrt])/g;

/** A character in markup: by its number, or by its name. */
const ENTITY = /&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z][a-z0-9]{0,31}));/g;

/** The named ones that stand for a character of `TAIL`, or that undoing goes on from. */
const NAMED: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['bsol', '\\'],
  ['fjlig', 'fj'],
  ['lowbar', '_'],
  ['percnt', '%'],
  ['period', '.'],
  ['underbar', '_'],
]);

/**
 * Any other of the two thousand names
 *
 * What it stands for is one character or two, and a name of a file that has
 * anything in that place counts as mentioned. No text has this character.
 */
const UNKNOWN = String.fromCharCode(0xffff);

/** A name without an extension. LaTeX adds one, and which one is up to its settings. */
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
    for (const reading of readingsOf(written)) {
      this.search(reading);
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
        if (endsWith(before, name)) {
          this.found(tail, name);
        }
      }
    }
  }

  private searchLatex(text: string): void {
    const names = new Map<string, (readonly [tail: string, name: string])[]>();
    for (const [tail, ends] of this.missing) {
      for (const name of ends) {
        const bare = name.slice(0, name.lastIndexOf('.'));
        names.set(bare, [...(names.get(bare) ?? []), [tail, name]]);
      }
    }
    for (const [, path = ''] of text.matchAll(LATEX_NAME)) {
      for (const match of names.get(path.slice(path.lastIndexOf('/') + 1).trim()) ?? []) {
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

/** Whether a text ends with a name, as far as that can be told. */
function endsWith(text: string, name: string): boolean {
  if (!text.includes(UNKNOWN)) {
    return text.endsWith(name);
  }
  // From the end, how much of the name can be left before each character
  let left = new Set([name.length]);
  for (let index = text.length - 1; index >= 0 && left.size > 0 && !left.has(0); index -= 1) {
    const character = text.charAt(index);
    const next = new Set<number>();
    for (const length of left) {
      if (character === UNKNOWN) {
        next.add(length - 1).add(Math.max(0, length - 2));
      } else if (name.charAt(length - 1) === character) {
        next.add(length - 1);
      }
    }
    left = next;
  }
  return left.has(0);
}

/**
 * A text as it is written, and as it can be meant
 *
 * The name of a file goes through up to three hands on its way into a text: a
 * link encodes it, markup has entities for some of its characters, and a string
 * of a program has a backslash before others. So they are undone in the reverse
 * order, each of them once, because a name can look like the next one. Which of
 * them a text has does not matter: every step is looked at.
 */
function readingsOf(written: string): ReadonlySet<string> {
  const inString = withoutBackslashes(written);
  // Markdown in a string of JSON, such as a cell of a notebook, has two of them
  const inMarkup = withoutBackslashes(inString);
  const inLink = withoutEntities(inMarkup);
  const encoded = decodeLinks(inMarkup);
  return new Set(
    [written, inString, inMarkup, inLink, decodeLinks(inLink), encoded, withoutEntities(encoded)].map(
      (text) => (text === written ? text : comparable(text))
    )
  );
}

function withoutBackslashes(text: string): string {
  // A line break or a tab in a string of a program is no part of a name
  return text.replace(ESCAPED, (_escaped, code?: string, character?: string) =>
    code === undefined ? (character ?? ' ') : String.fromCharCode(parseInt(code, 16))
  );
}

function withoutEntities(text: string): string {
  return text.replace(ENTITY, (entity, inHex?: string, inDecimal?: string, name?: string) => {
    const code = inHex === undefined ? Number(inDecimal) : parseInt(inHex, 16);
    if (Number.isNaN(code)) {
      return NAMED.get(name ?? '') ?? UNKNOWN;
    }
    return code > 0x10ffff ? entity : String.fromCodePoint(code);
  });
}

function decodeLinks(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/g, (encoded) => {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  });
}

export function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}
