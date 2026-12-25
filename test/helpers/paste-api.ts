/**
 * The part of the API for pasting that the kit's mock of `vscode` does not have
 *
 * Apart from the other helpers, because the mock is made of it: nothing here
 * can import `vscode`.
 */

import { vi } from 'vitest';

/** The part of `SnippetString` that the extension uses. */
class SnippetString {
  value = '';
  private stops = 0;

  appendText(text: string): this {
    this.value += escapeSnippet(text);
    return this;
  }

  appendPlaceholder(text: string): this {
    this.stops += 1;
    this.value += `\${${String(this.stops)}:${escapeSnippet(text)}}`;
    return this;
  }
}

function escapeSnippet(text: string): string {
  return text.replace(/[$}\\]/g, '\\$&');
}

/** What the mock of `vscode` needs besides what the kit puts there. */
export function addPasteApi<T extends object>(vscode: T): T {
  class DocumentDropOrPasteEditKind {
    static readonly Empty = new DocumentDropOrPasteEditKind('');
    constructor(readonly value: string) {}
    append(...parts: string[]): DocumentDropOrPasteEditKind {
      return new DocumentDropOrPasteEditKind([this.value, ...parts].filter(Boolean).join('.'));
    }
  }
  class DocumentPasteEdit {
    constructor(
      readonly insertText: string | SnippetString,
      readonly title: string,
      readonly kind: DocumentDropOrPasteEditKind
    ) {}
  }
  const mock = vscode as { languages: object; workspace: object };
  Object.assign(mock.languages, {
    registerDocumentPasteEditProvider: vi.fn(() => ({ dispose: vi.fn() })),
  });
  Object.assign(mock.workspace, { notebookDocuments: [] });
  return Object.assign(vscode, {
    SnippetString,
    DocumentDropOrPasteEditKind,
    DocumentPasteEdit,
    DocumentPasteTriggerKind: { Automatic: 0, PasteAs: 1 },
  });
}
