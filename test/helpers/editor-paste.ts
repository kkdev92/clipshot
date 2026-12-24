/**
 * VS Code's own paste, as far as an extension takes part in it
 *
 * The kit's mock has no paste providers. This stands in for them, and behaves
 * as VS Code does where it matters here: only a provider of the kind that is
 * asked for is asked, the image can be read only while it is, and typing in the
 * meantime ends the paste without a word. An ordinary paste asks everyone, and
 * takes the edit of the provider that ranks first.
 */

import { vi } from 'vitest';
import type * as vscodeTypes from 'vscode';

/** A picture or a file on the clipboard. */
export interface ClipboardFile {
  readonly mimeType: string;
  readonly data: Buffer;
  /** Where the file is. A screenshot is data only, and is nowhere. */
  readonly uri?: vscodeTypes.Uri;
  /** The name of the file (default: the one at the end of `uri`). */
  readonly name?: string;
}

/** What is on the clipboard. */
export interface ClipboardContent {
  readonly text?: string;
  /** Addresses, the way the Explorer view of VS Code copies files. */
  readonly uriList?: readonly string[];
  readonly files?: readonly ClipboardFile[];
}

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

/** What is in the document once a snippet has been inserted. */
function textOf(insertText: string | vscodeTypes.SnippetString): string {
  return typeof insertText === 'string'
    ? insertText
    : insertText.value
        .replace(/\$\{\d+:((?:\\.|[^\\}])*)\}/g, '$1')
        .replace(/\\([$}\\])/g, '$1');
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

/** What VS Code hands to a paste provider, until `isOver`. */
export function createDataTransfer(
  content: ClipboardContent,
  isOver: () => boolean = () => false
): vscodeTypes.DataTransfer {
  // Several files of one type are several entries under the same key
  const entries: [string, vscodeTypes.DataTransferItem][] = [];
  const add = (mimeType: string, value: string, file?: ClipboardFile): void => {
    const item: Pick<vscodeTypes.DataTransferItem, 'value' | 'asString' | 'asFile'> = {
      value,
      asString: () => Promise.resolve(value),
      asFile: () =>
        file && {
          name: file.name ?? file.uri?.path.split('/').at(-1) ?? 'image.png',
          ...(file.uri !== undefined && { uri: file.uri }),
          data: () =>
            isOver() ? Promise.reject(new Error('The paste is over')) : Promise.resolve(file.data),
        },
    };
    entries.push([mimeType, item as vscodeTypes.DataTransferItem]);
  };

  if (content.text !== undefined) {
    add('text/plain', content.text);
  }
  if (content.uriList !== undefined) {
    add('text/uri-list', content.uriList.join('\r\n'));
  }
  for (const file of content.files ?? []) {
    add(file.mimeType, '', file);
  }
  return {
    get: (mimeType: string) => entries.find(([type]) => type === mimeType)?.[1],
    set: () => undefined,
    forEach: (callback: (item: vscodeTypes.DataTransferItem, mimeType: string) => void) =>
      entries.forEach(([mimeType, item]) => callback(item, mimeType)),
    [Symbol.iterator]: () => entries[Symbol.iterator](),
  } as unknown as vscodeTypes.DataTransfer;
}

export interface EditorPasteOptions {
  readonly content: ClipboardContent;
  /** The document with the cursor in it. Without one, no editor takes a paste. */
  readonly document?: vscodeTypes.TextDocument | undefined;
  /** Where the cursors in it are (default: at its start). */
  readonly ranges?: readonly vscodeTypes.Range[];
  /** Something the user does while the paste is running, which ends it. */
  readonly interruption?: () => void;
  /**
   * When the paste itself comes, if not while the command is running: some
   * milliseconds after it, or once something has happened
   *
   * The command waits for the answer to its request for a paste, not for the
   * paste. VS Code has forgotten who asked when that comes later, and makes an
   * ordinary paste of it.
   */
  readonly lateBy?: number | Promise<void>;
}

export interface EditorPasteLog {
  /** What VS Code put into the document. */
  readonly inserted: string[];
  /** The last of them as a snippet, if it was handed over as one. */
  snippet?: string;
  /** The commands that were run, in order. */
  readonly commands: string[];
}

/** What VS Code inserts for a picture in Markdown, where it has a provider of its own. */
export const OWN_IMAGE_PASTE = '![alt text](image.png)';

type Registration = [
  vscodeTypes.DocumentSelector,
  vscodeTypes.DocumentPasteEditProvider,
  vscodeTypes.DocumentPasteProviderMetadata,
];

/** A provider for a language ranks above one for '*', and as high as one whose pattern fits. */
function ranksFirst(selector: vscodeTypes.DocumentSelector): boolean {
  return [selector].flat().some((filter) => typeof filter === 'object' && filter.pattern === '**');
}

/** What the other side of a paste looks like: every command, and what it did. */
export async function installEditorPaste({
  content,
  document,
  ranges,
  interruption,
  lateBy,
}: EditorPasteOptions): Promise<EditorPasteLog> {
  const vscode = await import('vscode');
  const cursors = ranges ?? [new vscode.Range(0, 0, 0, 0)];
  const log: EditorPasteLog = { inserted: [], commands: [] };

  const live = <A extends unknown[]>(registrar: (...args: never[]) => vscodeTypes.Disposable): A[] => {
    const { calls, results } = vi.mocked(registrar).mock;
    return (calls as unknown as A[]).filter((_call, index) => {
      const { dispose } = results[index]?.value as { dispose: ReturnType<typeof vi.fn> };
      return dispose.mock.calls.length === 0;
    });
  };

  const insert = (text: string): void => {
    log.inserted.push(text);
    for (const [listener] of live<[(event: unknown) => void]>(
      vscode.workspace.onDidChangeTextDocument
    )) {
      listener({ document, contentChanges: [{ text }] });
    }
  };

  const ordinaryPaste = async (): Promise<void> => {
    if (document === undefined) {
      return;
    }
    const isMarkdown = document.languageId === 'markdown';
    const own = content.text ?? (isMarkdown && content.files !== undefined ? OWN_IMAGE_PASTE : '');
    const [registration] = live<Registration>(vscode.languages.registerDocumentPasteEditProvider);
    const answer = registration?.[1].provideDocumentPasteEdits?.(
      document,
      cursors,
      createDataTransfer(content),
      { triggerKind: vscode.DocumentPasteTriggerKind.Automatic, only: undefined },
      {} as vscodeTypes.CancellationToken
    );
    if (answer !== undefined && interruption !== undefined) {
      interruption();
      return;
    }
    const [edit] = (await answer) ?? [];
    const isFirst = registration !== undefined && (!isMarkdown || ranksFirst(registration[0]));
    const text = edit !== undefined && isFirst ? textOf(edit.insertText) : own;
    if (text !== '') {
      insert(text);
    }
  };

  const pasteAs = async (kind: string): Promise<void> => {
    if (document === undefined) {
      return;
    }
    if (typeof lateBy === 'number') {
      setTimeout(() => void ordinaryPaste(), lateBy);
      return;
    }
    if (lateBy !== undefined) {
      void lateBy.then(ordinaryPaste);
      return;
    }
    const provider = live<Registration>(vscode.languages.registerDocumentPasteEditProvider).find(
      ([, , metadata]) => metadata.providedPasteEditKinds.some((provided) => provided.value === kind)
    )?.[1];
    if (provider?.provideDocumentPasteEdits === undefined) {
      throw new Error(`No paste edits for '${kind}' found`);
    }

    let isOver = false;
    const answer = Promise.resolve(
      provider.provideDocumentPasteEdits(
        document,
        cursors,
        createDataTransfer(content, () => isOver),
        { triggerKind: vscode.DocumentPasteTriggerKind.PasteAs, only: undefined },
        {} as vscodeTypes.CancellationToken
      )
    ).finally(() => {
      isOver = true;
    });
    if (interruption !== undefined) {
      interruption();
      return;
    }

    const [edit] = (await answer) ?? [];
    const text = edit === undefined ? '' : textOf(edit.insertText);
    if (edit !== undefined && typeof edit.insertText !== 'string') {
      log.snippet = edit.insertText.value;
    }
    // An empty edit leaves the document as it is, a selection included
    if (text !== '') {
      insert(text);
    }
  };

  vi.mocked(vscode.commands.executeCommand).mockImplementation(((
    command: string,
    argument?: { kind: string }
  ) => {
    log.commands.push(command);
    if (command === 'editor.action.pasteAs' && argument !== undefined) {
      return pasteAs(argument.kind);
    }
    return command === 'editor.action.clipboardPasteAction'
      ? ordinaryPaste()
      : Promise.resolve(undefined);
  }) as never);
  return log;
}
