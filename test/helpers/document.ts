/**
 * Documents with a cursor in them, and editors that show one
 */

import { vi } from 'vitest';
import { Position, Range, Selection, workspace } from 'vscode';
import type { SnippetString, TextDocument, TextEditor, Uri, WorkspaceEdit } from 'vscode';

/** A document that takes a paste, and that a test can write into. */
export type TestDocument = TextDocument & { setText: (text: string) => void };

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
  const changed = (): Promise<boolean> => {
    (document as { version: number }).version += 1;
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
      return changed();
    }),
    insertSnippet: vi.fn((snippet: SnippetString) => {
      snippets.push(snippet.value);
      return changed();
    }),
  } as unknown as TestEditor;
}
