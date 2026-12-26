/**
 * Where a text is that has been put into a document
 *
 * What a document says does not tell which text is the one that was put in: it
 * can have been changed since, and stand in another place as well, by a copy or
 * by chance. So the places are followed while the document changes around them.
 */

import * as vscode from 'vscode';
import { escapeRegExp } from './mentions';

/** From the start of a document, in characters. */
export type Place = readonly [start: number, end: number];

type Change = Pick<vscode.TextDocumentContentChangeEvent, 'rangeOffset' | 'rangeLength' | 'text'>;

/** What can go on in a name or a path. In other letters, a sentence does. */
const GOES_ON = /[a-z0-9_.~-]$/i;
const IS_GONE_ON_WITH = /^[.~-]*[a-z0-9_]/i;

/** The spaces at the start of a line, in a pattern. */
const INDENTATION = '[ \\t]*';

export class TextPlaces implements vscode.Disposable {
  private readonly listener: vscode.Disposable;
  private readonly address: string;
  private readonly pattern: string;
  /** Empty until the text is in the document. */
  private places: readonly Place[] = [];
  /** At which of them it was joined to what was there already. */
  private joined: readonly boolean[] = [];
  private isCopied = false;

  /**
   * Waits for the text, and follows it from there
   *
   * @param document - The document that it is about to be put into
   * @param text - The text, at every cursor the same
   */
  constructor(document: vscode.Uri, text: string) {
    this.address = document.toString();
    this.pattern = patternOf(text);
    this.listener = vscode.workspace.onDidChangeTextDocument(({ document: changed, contentChanges }) => {
      if (changed.uri.toString() === this.address && contentChanges.length > 0) {
        this.follow(contentChanges, changed);
      }
    });
  }

  dispose(): void {
    this.listener.dispose();
  }

  /**
   * The places of the text in the document as it is now, from the top down
   *
   * @returns undefined when it is not there the way it was put in, or when it
   *   has been put in once more: which of the two is meant, nobody can tell then
   */
  findIn(content: string): readonly Place[] | undefined {
    const whole = new RegExp(`^(?:${this.pattern})$`);
    const isThere =
      this.places.length > 0 &&
      !this.isCopied &&
      this.places.every(
        (place, index) =>
          whole.test(content.slice(...place)) &&
          (this.joined[index] === true || !isJoined(content, place))
      );
    return isThere ? this.places : undefined;
  }

  private follow(changes: readonly Change[], document: vscode.TextDocument): void {
    const inserted = this.insertedBy(changes);
    if (this.places.length === 0) {
      if (inserted.length > 0) {
        const content = document.getText();
        this.places = inserted;
        this.joined = inserted.map((place) => isJoined(content, place));
      }
      return;
    }
    this.places = this.places.map((place) => moved(place, changes));
    // The undo and the redo of the editor take it out and put it back
    this.isCopied ||= inserted.some(
      ([start, end]) => !this.places.some((place) => place[0] === start && place[1] === end)
    );
  }

  /** Where the text is in what has been put in, once all of that is there. */
  private insertedBy(changes: readonly Change[]): Place[] {
    let shift = 0;
    return [...changes]
      .sort((one, other) => one.rangeOffset - other.rangeOffset)
      .flatMap(({ rangeOffset, rangeLength, text }) => {
        const start = rangeOffset + shift;
        shift += text.length - rangeLength;
        return placesOf(this.pattern, text).map(([from, to]): Place => [start + from, start + to]);
      });
  }
}

/** Where a text is in another one, whatever has been put in there. */
export function findText(text: string, content: string): Place[] {
  const pattern = patternOf(text);
  if (!text.endsWith('\n')) {
    return placesOf(pattern, content);
  }
  // What comes after it can have an indentation of its own, which stays
  return placesOf(pattern.slice(0, -INDENTATION.length), content).map(([start, end]): Place => {
    const line = content.slice(content.lastIndexOf('\n', start - 1) + 1, start);
    const [added = ''] = /^[ \t]*/.exec(line) ?? [];
    return [start, content.startsWith(added, end) ? end + added.length : end];
  });
}

/** Whether a name or a path at a place goes on before or after it. */
export function isJoined(content: string, [start, end]: Place): boolean {
  // The longest name is no longer than that
  const before = content.slice(Math.max(0, start - 1), start);
  const after = content.slice(end, end + 255);
  const text = content.slice(start, end);
  return (
    (GOES_ON.test(before) && GOES_ON.test(text.slice(0, 1))) ||
    (GOES_ON.test(text.slice(-1)) && IS_GONE_ON_WITH.test(after))
  );
}

/**
 * VS Code indents the lines after the first like the one the text goes into, and
 * ends them the way the document does.
 */
function patternOf(text: string): string {
  if (text === '') {
    return '(?!)';
  }
  return text
    .split(/\r?\n/)
    .map((line, index) => escapeRegExp(index === 0 ? line : line.trimStart()))
    .join(`\\r?\\n${INDENTATION}`);
}

function placesOf(pattern: string, content: string): Place[] {
  return [...content.matchAll(new RegExp(pattern, 'g'))].map(({ index, 0: match }): Place => [
    index,
    index + match.length,
  ]);
}

/** A place after changes, with everything in it that was put in the place of a part of it. */
function moved(place: Place, changes: readonly Change[]): Place {
  // From the end, so that the ones before still are where they say
  return [...changes]
    .sort((one, other) => other.rangeOffset - one.rangeOffset)
    .reduce<Place>(([start, end], { rangeOffset, rangeLength, text }) => {
      const rangeEnd = rangeOffset + rangeLength;
      const shift = text.length - rangeLength;
      // A text that has been taken out is put back where it was
      const isPutBack = start === end && rangeOffset === start && rangeLength === 0;
      if (rangeOffset >= end && !isPutBack) {
        return [start, end];
      }
      if (rangeEnd <= start && !isPutBack) {
        return [start + shift, end + shift];
      }
      return [Math.min(start, rangeOffset), Math.max(end, rangeEnd) + shift];
    }, place);
}
