/**
 * Documents with a cursor in them, and editors that show one
 */

import { vi } from 'vitest';
import { Position, Range, Selection, workspace } from 'vscode';
import type {
  Disposable,
  SnippetString,
  TextDocument,
  TextEditor,
  Uri,
  WorkspaceEdit,
} from 'vscode';

/** A document that takes a paste, and that a test can write into. */
export type TestDocument = TextDocument & { setText: (text: string) => void };

/** What everyone has registered who has not stopped listening. */
export function listeningTo<A extends unknown[]>(registrar: (...args: never[]) => Disposable): A[] {
  const { calls, results } = vi.mocked(registrar).mock;
  return (calls as unknown as A[]).filter((_call, index) => {
    const { dispose } = results[index]?.value as { dispose: ReturnType<typeof vi.fn> };
    return dispose.mock.calls.length === 0;
  });
}

/** What is in the document once a snippet has been inserted. */
export function textOf(insertText: string | SnippetString): string {
  return typeof insertText === 'string'
    ? insertText
    : insertText.value
        .replace(/\$\{\d+:((?:\\.|[^\\}])*)\}/g, '$1')
        .replace(/\\([$}\\])/g, '$1');
}

/** A part of a document, in characters from its start, and what comes in its place. */
export type Replacement = readonly [start: number, end: number, text: string];

/** Changes a document in one go, and tells everyone, the way VS Code does. */
export function change(document: TestDocument, ...replacements: readonly Replacement[]): void {
  const fromTheEnd = [...replacements].sort(([one], [other]) => other - one);
  for (const [start, end, text] of fromTheEnd) {
    document.setText(document.getText().slice(0, start) + text + document.getText().slice(end));
  }
  (document as { version: number }).version += 1;
  const contentChanges = fromTheEnd.map(([start, end, text]) => ({
    rangeOffset: start,
    rangeLength: end - start,
    text,
  }));
  for (const [listener] of listeningTo<[(event: unknown) => void]>(
    workspace.onDidChangeTextDocument
  )) {
    listener({ document, contentChanges });
  }
}

/** Puts a text into the place of ranges, one for each cursor. */
export function replaceIn(document: TestDocument, ranges: readonly Range[], text: string): void {
  change(
    document,
    ...ranges.map(({ start, end }): Replacement => [
      document.offsetAt(start),
      document.offsetAt(end),
      text,
    ])
  );
}

export function createDocument(
  uri: Uri,
  languageId: string,
  isUntitled = false,
  text = ''
): TestDocument {
  let content = text;
  const offsetAt = ({ line, character }: Position): number =>
    content.split('\n').slice(0, line).join('\n').length + (line === 0 ? 0 : 1) + character;
  return {
    uri,
    languageId,
    isUntitled,
    version: 1,
    get lineCount() {
      return content.split('\n').length;
    },
    lineAt: (line: number) => ({ text: content.split('\n')[line] }),
    offsetAt,
    getText: (range?: Range) =>
      range === undefined ? content : content.slice(offsetAt(range.start), offsetAt(range.end)),
    positionAt: (offset: number) => {
      const lines = content.slice(0, offset).split('\n');
      return new Position(lines.length - 1, lines.at(-1)?.length ?? 0);
    },
    setText: (changed: string) => {
      content = changed;
    },
  } as unknown as TestDocument;
}

/**
 * A document with a cursor in it, or something selected
 *
 * @param marked - Its text, with `|` at the cursor, or at both ends of what is selected
 */
export function createPlace(
  uri: Uri,
  languageId: string,
  marked: string
): { document: TestDocument; range: Range } {
  const first = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  const before = marked.slice(0, first);
  const selected = marked.slice(first + 1, Math.max(first + 1, last));
  const positionAfter = (text: string): [number, number] => {
    const lines = text.split('\n');
    return [lines.length - 1, lines.at(-1)?.length ?? 0];
  };
  return {
    document: createDocument(uri, languageId, false, before + selected + marked.slice(last + 1)),
    range: new Range(...positionAfter(before), ...positionAfter(before + selected)),
  };
}

/** Opens documents, which `workspace.applyEdit` changes from then on. */
export function openDocuments(...documents: readonly TestDocument[]): void {
  Object.assign(workspace, { textDocuments: documents });
  vi.mocked(workspace.applyEdit).mockImplementation((edit) => {
    for (const document of documents) {
      const entries = (edit as RecordedEdit)._getEntries(document.uri);
      // From the end, so that what comes before keeps its place
      for (const { range, newText } of [...entries].reverse()) {
        const end = document.getText().length - document.getText(toEnd(range)).length;
        const start = end - document.getText(range).length;
        document.setText(
          document.getText().slice(0, start) + newText + document.getText().slice(end)
        );
      }
    }
    return Promise.resolve(true);
  });
}

type RecordedEdit = WorkspaceEdit & {
  _getEntries: (uri: Uri) => readonly { readonly range: Range; readonly newText: string }[];
};

function toEnd({ end }: Range): Range {
  return new Range(end.line, end.character, Number.MAX_SAFE_INTEGER, 0);
}

/** An editor, and what the extension puts into it by itself. */
export type TestEditor = TextEditor & {
  readonly typed: string[];
  readonly snippets: string[];
  readonly edit: ReturnType<typeof vi.fn>;
};

/** An editor that takes what it gets, by default at the start of the document. */
export function createEditor(
  document: TextDocument,
  selections: readonly Range[] = [new Range(0, 0, 0, 0)]
): TestEditor {
  const typed: string[] = [];
  const snippets: string[] = [];
  const put = (text: string): Promise<boolean> => {
    replaceIn(document as TestDocument, selections, text);
    return Promise.resolve(true);
  };
  const type = (_at: unknown, text: string): void => void typed.push(text);
  return {
    document,
    selections: selections.map(({ start, end }) => new Selection(start, end)),
    typed,
    snippets,
    edit: vi.fn((build: (builder: { insert: typeof type; replace: typeof type }) => void) => {
      build({ insert: type, replace: type });
      return put(typed.at(-1) ?? '');
    }),
    insertSnippet: vi.fn((snippet: SnippetString) => {
      snippets.push(snippet.value);
      return put(textOf(snippet));
    }),
  } as unknown as TestEditor;
}
