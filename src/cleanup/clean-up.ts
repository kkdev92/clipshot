/**
 * Choosing images that nothing mentions, and putting them into the trash
 */

import * as vscode from 'vscode';
import {
  plainText,
  toPickButton,
  toPickItem,
  type OperationContext,
  type QuickInputService,
} from '@kkdev92/vscode-ext-kit';
import { toErrorFields } from '../core/errors';
import type { Logger } from '../core/types';
import { moveToTrash } from '../image/trash';
import { findUnusedImages, type SearchResult, type UnusedImage } from './unused-images';

/** How often the number of files that have been read is shown, in milliseconds. */
const PROGRESS_INTERVAL_MS = 100;

export interface CleanUpOptions {
  readonly context: OperationContext;
  readonly ask: QuickInputService;
  readonly logger: Logger;
  /** The save directories that are set for a workspace folder. */
  readonly directoriesIn: (folder: vscode.Uri) => readonly string[];
}

/**
 * Lets the user choose among the images that no file mentions
 *
 * Nothing is chosen beforehand, and nothing is deleted that was not chosen: a
 * file outside the workspace can refer to an image as well.
 */
export async function cleanUp(options: CleanUpOptions): Promise<void> {
  const { context, logger } = options;
  const tell = (message: string): void => context.notify.info(plainText(message), { wait: false });

  const result = await search(options);
  if (result === undefined) {
    return;
  }
  const { total, unused, unread } = result;
  logger.info('Looked for unused images', { total, unused: unused.length, unread: unread.length });
  if (unread.length > 0) {
    logger.info('Files that were not read', { files: unread.map((file) => file.toString()) });
  }
  if (unused.length === 0) {
    tell(
      total === 0
        ? vscode.l10n.t('There are no images in the folders ClipShot saves to')
        : vscode.l10n.t('Every image in the folders ClipShot saves to is mentioned in a file')
    );
    return;
  }

  const chosen = await choose(options, result);
  if (chosen !== undefined && chosen.length > 0) {
    await remove(options, chosen, tell);
  }
}

function search({ context, directoriesIn }: CleanUpOptions): Promise<SearchResult | undefined> {
  return context.progress.run(
    {
      title: vscode.l10n.t('Looking for unused images'),
      location: 'notification',
      cancellable: true,
    },
    (progress, signal) => {
      let shown = 0;
      let percent = 0;
      return findUnusedImages({
        directoriesIn,
        signal,
        onProgress: (done, total) => {
          if (Date.now() - shown < PROGRESS_INTERVAL_MS) {
            return;
          }
          shown = Date.now();
          const now = Math.floor((done / total) * 100);
          progress.report({
            message: vscode.l10n.t('{0} of {1} files', done, total),
            increment: now - percent,
          });
          percent = now;
        },
      });
    }
  );
}

async function choose(
  { context, ask }: CleanUpOptions,
  { unused, unread }: SearchResult
): Promise<readonly UnusedImage[] | undefined> {
  const show = toPickButton('eye', { tooltip: vscode.l10n.t('Show') });
  const dates = new Intl.DateTimeFormat(vscode.env.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const items = unused.map((image) =>
    toPickItem(image, {
      label: vscode.workspace.asRelativePath(image.uri),
      description: `${sizeOf(image.size)} · ${dates.format(image.modified)}`,
      buttons: [show],
    })
  );
  const whole = unused.reduce((sum, { size }) => sum + size, 0);

  const chosen = await ask.many(items, {
    title: `${vscode.l10n.t('Unused images')}: ${String(unused.length)} (${sizeOf(whole)})`,
    placeHolder:
      unread.length === 0
        ? vscode.l10n.t('No file in the workspace mentions these. Choose what goes into the trash')
        : vscode.l10n.t(
            'No file mentions these, but {0} could not be read. Choose what goes into the trash',
            unread.length
          ),
    // The image that is shown takes the focus
    ignoreFocusOut: true,
    signal: context.signal,
    onTriggerItemButton: (_button, { value }) => {
      void vscode.commands.executeCommand('vscode.open', value.uri, {
        preview: true,
        preserveFocus: true,
      });
    },
  });
  return chosen?.map(({ value }) => value);
}

/**
 * The ones among the images that still are what the list has said
 *
 * It can have been open for a while. An image that has been replaced since is
 * one that nobody has chosen, and one that a file mentions now is in use.
 */
async function stillUnused(
  options: CleanUpOptions,
  images: readonly UnusedImage[],
  tell: (message: string) => void
): Promise<readonly UnusedImage[]> {
  const result = await search(options);
  if (result === undefined) {
    // Called off
    return [];
  }
  const now = new Map(result.unused.map((image) => [image.uri.toString(), image]));
  const same = images.filter(({ uri, size, modified }) => {
    const found = now.get(uri.toString());
    return found?.size === size && found.modified === modified;
  });
  if (same.length < images.length) {
    tell(
      vscode.l10n.t(
        'Images left alone, because they have been changed or mentioned since: {0}',
        images.length - same.length
      )
    );
  }
  return same;
}

async function remove(
  options: CleanUpOptions,
  chosen: readonly UnusedImage[],
  tell: (message: string) => void
): Promise<void> {
  const { context, logger } = options;
  const images = await stillUnused(options, chosen, tell);
  let removed = 0;
  const left: UnusedImage[] = [];
  for (const image of images) {
    if (await moveToTrash(image.uri)) {
      removed += 1;
    } else {
      left.push(image);
    }
  }
  if (removed > 0) {
    tell(vscode.l10n.t('Images in the trash now: {0}', removed));
  }
  if (left.length === 0) {
    return;
  }

  const isWanted = await context.notify.confirm(
    plainText(
      vscode.l10n.t('There is no trash for {0} of the images. Delete them for good?', left.length)
    ),
    { yesText: vscode.l10n.t('Delete'), noText: vscode.l10n.t('Keep') }
  );
  if (!isWanted) {
    return;
  }
  // The question can have been open for as long as the list
  const doomed = await stillUnused(options, left, tell);
  const failed: UnusedImage[] = [];
  for (const image of doomed) {
    try {
      await vscode.workspace.fs.delete(image.uri);
    } catch (error) {
      logger.warn('Could not delete an image', toErrorFields(error));
      failed.push(image);
    }
  }
  if (failed.length < doomed.length) {
    tell(vscode.l10n.t('Images deleted: {0}', doomed.length - failed.length));
  }
  if (failed.length > 0) {
    context.notify.warn(
      plainText(vscode.l10n.t('Images that could not be deleted: {0}', failed.length)),
      { wait: false }
    );
  }
}

function sizeOf(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  return megabytes < 1 ? `${String(Math.ceil(bytes / 1024))} KB` : `${megabytes.toFixed(1)} MB`;
}
