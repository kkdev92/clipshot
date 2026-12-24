/**
 * Taking a paste back: its text out of the document, and its images away
 *
 * The undo of the editor takes back the text and leaves the images behind. It
 * is also in the way when something else has been typed since.
 */

import * as vscode from 'vscode';
import { FileOperationError } from '../core/errors';
import type { PasteTrace, ProcessedImage } from '../core/types';
import { moveToTrash } from '../image/trash';
import { escapeRegExp, MentionSearch } from './mentions';

/** Asks the user something that can be answered with yes or no. */
export type Ask = (question: string, yes: string) => Promise<boolean>;

/**
 * Takes a paste back
 *
 * @param paste - What the paste has left behind
 * @param ask - Called before an image is deleted that has nothing to do with
 *   the document any more
 * @returns what is not as it was before, for the user to read
 */
export async function undoPaste(
  { document: uri, text, replaced, saved }: PasteTrace,
  ask: Ask
): Promise<string | undefined> {
  const document = await openDocument(uri);
  const content = document?.getText() ?? '';
  const places = findText(text, content);
  const documentName = vscode.workspace.asRelativePath(uri);

  // A text that is there more often, or less, is not the one that was pasted
  if (document !== undefined && places.length > 0 && places.length === replaced.length) {
    const edit = new vscode.WorkspaceEdit();
    places.forEach(([start, end], index) =>
      edit.replace(
        uri,
        new vscode.Range(document.positionAt(start), document.positionAt(end)),
        replaced[index] ?? ''
      )
    );
    if (!(await vscode.workspace.applyEdit(edit))) {
      throw new FileOperationError(
        'VS Code did not apply the edit',
        vscode.l10n.t('{0} could not be changed', documentName)
      );
    }
  } else if (mentionedIn(content, saved).length > 0) {
    return vscode.l10n.t(
      'Nothing was undone, because the text for the image in {0} has been changed since',
      documentName
    );
  } else if (
    !(await ask(
      vscode.l10n.t('{0} does not refer to the image any more. Delete {1}?', documentName, nameOf(saved)),
      vscode.l10n.t('Delete')
    ))
  ) {
    return undefined;
  }

  // The same image can be there a second time, by a copy of the text
  const kept = mentionedIn(document?.getText() ?? '', saved);
  for (const image of saved) {
    if (!kept.includes(image)) {
      await discard(image);
    }
  }
  return kept.length === 0
    ? undefined
    : vscode.l10n.t('{0} was kept, because {1} still refers to it', nameOf(kept), documentName);
}

function mentionedIn(text: string, images: readonly ProcessedImage[]): readonly ProcessedImage[] {
  const search = new MentionSearch(images.map(({ fileName }) => fileName));
  search.read(text);
  return images.filter(({ fileName }) => search.has(fileName));
}

function nameOf(images: readonly ProcessedImage[]): string {
  return images.map(({ relativePath }) => relativePath).join(', ');
}

/** @returns undefined when the document is no longer there */
async function openDocument(uri: vscode.Uri): Promise<vscode.TextDocument | undefined> {
  const address = uri.toString();
  const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === address);
  if (open !== undefined || uri.scheme === 'untitled') {
    return open;
  }
  return vscode.workspace.openTextDocument(uri).then(
    (document) => document,
    () => undefined
  );
}

/** Where a text is, however VS Code has indented the lines after the first. */
function findText(text: string, content: string): [start: number, end: number][] {
  const pattern = text
    .split('\n')
    .map((line, index) => escapeRegExp(index === 0 ? line : line.trimStart()))
    .join('\\r?\\n[ \\t]*');
  return [...content.matchAll(new RegExp(pattern, 'g'))].map(({ index, 0: match }) => [
    index,
    index + match.length,
  ]);
}

async function discard({ uri, relativePath, fileSize }: ProcessedImage): Promise<void> {
  let size: number;
  try {
    ({ size } = await vscode.workspace.fs.stat(uri));
  } catch {
    // Someone else was faster
    return;
  }
  if (await moveToTrash(uri)) {
    return;
  }
  if (size !== fileSize) {
    // There would be no way back to what somebody has made of it since
    throw new FileOperationError(
      `${relativePath} is not the file that was saved`,
      vscode.l10n.t('{0} has been changed since, and there is no trash for it here', relativePath)
    );
  }
  await vscode.workspace.fs.delete(uri);
}
