/**
 * Taking a paste back: its text out of the document, and its images away
 *
 * The undo of the editor takes back the text and leaves the images behind. It
 * is also in the way when something else has been typed since.
 */

import * as vscode from 'vscode';
import { FileOperationError, getUserErrorMessage, isFileNotFound } from '../core/errors';
import type { PasteTrace, ProcessedImage } from '../core/types';
import { fingerprintOf } from '../image/fingerprint';
import { moveToTrash } from '../image/trash';
import { MentionSearch } from './mentions';
import { findText, isJoined, type Place } from './text-places';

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
  paste: PasteTrace,
  ask: Ask
): Promise<string | undefined> {
  const { document: uri, replaced, saved } = paste;
  const document = await openDocument(uri);
  const content = document?.getText() ?? '';
  const places = placesOf(paste, content);
  const documentName = vscode.workspace.asRelativePath(uri);

  if (document !== undefined && places !== undefined) {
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

  const kept: ProcessedImage[] = [];
  const failures: unknown[] = [];
  for (const image of saved) {
    // The same image can be there a second time, by a copy of the text. And it
    // can get there while the one before it is deleted
    if (mentionedIn(document?.getText() ?? '', [image]).length > 0) {
      kept.push(image);
      continue;
    }
    try {
      await discard(image);
    } catch (error) {
      // The text for the others is gone as well by now
      failures.push(error);
    }
  }

  const leftover =
    kept.length === 0
      ? undefined
      : vscode.l10n.t('{0} was kept, because {1} still refers to it', nameOf(kept), documentName);
  if (failures.length > 0) {
    throw new FileOperationError(
      failures.map((error) => (error instanceof Error ? error.message : String(error))).join('; '),
      [...failures.map(getUserErrorMessage), leftover].filter((text) => text !== undefined).join('; ')
    );
  }
  return leftover;
}

function mentionedIn(text: string, images: readonly ProcessedImage[]): readonly ProcessedImage[] {
  const search = new MentionSearch(images.map(({ fileName }) => fileName));
  search.read(text);
  return images.filter(({ fileName }) => search.has(fileName));
}

function nameOf(images: readonly ProcessedImage[]): string {
  return images.map(({ relativePath }) => relativePath).join(', ');
}

/**
 * @returns undefined when the document is no longer there
 * @throws FileOperationError when it is, or may be, and does not open: it can
 *   still refer to the image
 */
async function openDocument(uri: vscode.Uri): Promise<vscode.TextDocument | undefined> {
  const address = uri.toString();
  const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === address);
  if (open !== undefined || uri.scheme === 'untitled') {
    return open;
  }
  try {
    return await vscode.workspace.openTextDocument(uri);
  } catch (error) {
    if (await isGone(uri)) {
      return undefined;
    }
    throw new FileOperationError(
      `Could not open the document: ${error instanceof Error ? error.message : String(error)}`,
      vscode.l10n.t('{0} could not be opened', vscode.workspace.asRelativePath(uri))
    );
  }
}

async function isGone(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return false;
  } catch (error) {
    return isFileNotFound(error);
  }
}

/**
 * Where the text of a paste is, one place for each cursor
 *
 * @returns undefined when it has been changed, or when nobody can tell which of
 *   several is the one that was pasted
 */
function placesOf(
  { text, replaced, saved, places }: PasteTrace,
  content: string
): readonly Place[] | undefined {
  const there = places.findIn(content);
  if (there?.length === replaced.length) {
    return there;
  }
  // It can have been moved, and is the one that was pasted if nothing else in
  // the document has to do with the image
  const found = findText(text, content);
  const isMoved =
    found.length === replaced.length &&
    new Set(replaced).size === 1 &&
    !found.some((place) => isJoined(content, place)) &&
    mentionedIn(text, saved).length === saved.length &&
    mentionedIn(without(content, found), saved).length === 0;
  return isMoved ? found : undefined;
}

function without(content: string, places: readonly Place[]): string {
  const ends = [0, ...places.map(([, end]) => end)];
  const starts = [...places.map(([start]) => start), content.length];
  return ends.map((end, index) => content.slice(end, starts[index])).join('\n');
}

async function discard({ uri, relativePath, fingerprint }: ProcessedImage): Promise<void> {
  try {
    await vscode.workspace.fs.stat(uri);
  } catch {
    // Someone else was faster
    return;
  }
  if (await moveToTrash(uri)) {
    return;
  }
  if (fingerprintOf(await vscode.workspace.fs.readFile(uri)) !== fingerprint) {
    // There would be no way back to what somebody has made of it since
    throw new FileOperationError(
      `${relativePath} is not the file that was saved`,
      vscode.l10n.t('{0} has been changed since, and there is no trash for it here', relativePath)
    );
  }
  await vscode.workspace.fs.delete(uri);
}
