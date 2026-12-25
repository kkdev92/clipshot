/**
 * Choosing unused images, and putting them into the trash
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as vscode from 'vscode';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import type { PickItem, PickOptions } from '@kkdev92/vscode-ext-kit';
import { cleanUp, type CleanUpOptions } from '../../src/cleanup/clean-up';
import {
  findUnusedImages,
  type SearchResult,
  type UnusedImage,
} from '../../src/cleanup/unused-images';
import { fileUri } from '../helpers/uri';

vi.mock('../../src/cleanup/unused-images', () => ({ findUnusedImages: vi.fn() }));

type Item = PickItem<UnusedImage>;

function imageAt(path: string, size = 2048): UnusedImage {
  return { uri: fileUri(`/workspace/${path}`), size, modified: Date.UTC(2026, 11, 24) };
}

describe('cleanUp', () => {
  const [one, two] = [imageAt('.clipshot/1.png'), imageAt('.clipshot/2.png', 3 * 1024 * 1024)];
  const many = vi.fn<(items: readonly Item[], options: PickOptions<Item>) => Promise<unknown>>();
  const notify = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), confirm: vi.fn() };
  const report = vi.fn();
  const remove = vi.fn();
  let options: CleanUpOptions;

  function find(result: Partial<SearchResult> | undefined): void {
    vi.mocked(findUnusedImages).mockResolvedValue(
      result && { total: 5, unused: [], unread: [], ...result }
    );
  }

  /** What a search finds that comes after the ones before. */
  function findNext(unused: readonly UnusedImage[]): void {
    vi.mocked(findUnusedImages).mockResolvedValueOnce({ total: 5, unused: [one, two], unread: [] });
    find({ unused });
  }

  /** Choose the items with these positions. */
  function choose(...positions: number[]): void {
    many.mockImplementation((items) => Promise.resolve(positions.map((at) => items[at])));
  }

  function told(): string[] {
    return notify.info.mock.calls.map(([message]) => message as string);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    many.mockResolvedValue(undefined);
    notify.confirm.mockResolvedValue(false);
    remove.mockResolvedValue(undefined);
    Object.assign(vscode.workspace.fs, { delete: remove });
    options = {
      context: {
        notify,
        signal: new AbortController().signal,
        progress: {
          run: (_options: unknown, task: (...args: unknown[]) => unknown) =>
            task({ report }, new AbortController().signal),
        },
      } as never,
      ask: { many } as never,
      logger: createMockLogger(vi),
      directoriesIn: () => [],
    };
  });

  it('offers what has been found, with nothing chosen', async () => {
    find({ unused: [one, two] });

    await cleanUp(options);

    const [items, { title, placeHolder }] = many.mock.calls[0]!;
    expect(items.map(({ label, picked }) => [label, picked])).toEqual([
      [one.uri.fsPath, undefined],
      [two.uri.fsPath, undefined],
    ]);
    expect(items[0]?.description).toMatch(/^2 KB · .*2026/);
    expect(items[1]?.description).toMatch(/^3\.0 MB · /);
    expect(title).toBe('Unused images: 2 (3.0 MB)');
    expect(placeHolder).toContain('No file in the workspace mentions these');
    expect(remove).not.toHaveBeenCalled();
    expect(told()).toEqual([]);
  });

  it('puts what is chosen into the trash, and nothing else', async () => {
    find({ unused: [one, two] });
    choose(1);

    await cleanUp(options);

    expect(remove.mock.calls).toEqual([[two.uri, { useTrash: true }]]);
    expect(told()).toEqual(['Images in the trash now: 1']);
    expect(notify.confirm).not.toHaveBeenCalled();
  });

  // The list can have been open for a while
  it.each<[string, UnusedImage[]]>([
    ['has another size', [{ ...one, size: one.size + 1 }, two]],
    ['was written since', [{ ...one, modified: one.modified + 1 }, two]],
    ['is mentioned now, or is gone', [two]],
  ])('leaves an image alone that %s', async (_case, unused) => {
    findNext(unused);
    choose(0, 1);

    await cleanUp(options);

    expect(remove.mock.calls).toEqual([[two.uri, { useTrash: true }]]);
    expect(told()).toEqual([
      'Images left alone, because they have been changed or mentioned since: 1',
      'Images in the trash now: 1',
    ]);
  });

  it('removes nothing when the last look is called off', async () => {
    findNext([one, two]);
    vi.mocked(findUnusedImages).mockResolvedValue(undefined);
    choose(0, 1);

    await cleanUp(options);

    expect(remove).not.toHaveBeenCalled();
    expect(told()).toEqual([]);
  });

  it.each([
    ['the list is closed', undefined],
    ['nothing is chosen', []],
  ])('does nothing when %s', async (_case, answer) => {
    find({ unused: [one] });
    many.mockResolvedValue(answer);

    await cleanUp(options);

    expect(remove).not.toHaveBeenCalled();
    expect(told()).toEqual([]);
  });

  it.each([
    [0, 'There are no images'],
    [5, 'Every image'],
  ])('says so when %i images are there and none is unused', async (total, message) => {
    find({ total });

    await cleanUp(options);

    expect(told()).toEqual([expect.stringContaining(message)]);
    expect(many).not.toHaveBeenCalled();
  });

  it('says how many files it could not look into', async () => {
    find({ unused: [one], unread: [fileUri('/workspace/large.json')] });

    await cleanUp(options);

    expect(many.mock.calls[0]?.[1].placeHolder).toContain('but 1 could not be read');
    expect(options.logger.info).toHaveBeenCalledWith('Files that were not read', {
      files: [fileUri('/workspace/large.json').toString()],
    });
  });

  it('says nothing when it is called off', async () => {
    find(undefined);

    await cleanUp(options);

    expect(told()).toEqual([]);
    expect(many).not.toHaveBeenCalled();
  });

  it('shows an image, and leaves the list open', async () => {
    find({ unused: [one] });
    await cleanUp(options);
    const [[item], { onTriggerItemButton, ignoreFocusOut }] = many.mock.calls[0]!;

    onTriggerItemButton?.(item!.buttons![0]!, item!, {} as never);

    expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
      'vscode.open',
      one.uri,
      expect.objectContaining({ preserveFocus: true })
    );
    expect(ignoreFocusOut).toBe(true);
  });

  it('shows how far the search is, but not for every file', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
    try {
      vi.mocked(findUnusedImages).mockImplementation(({ onProgress }) => {
        onProgress(1, 200);
        onProgress(2, 200);
        vi.setSystemTime(2000);
        onProgress(100, 200);
        return Promise.resolve(undefined);
      });

      await cleanUp(options);
    } finally {
      vi.useRealTimers();
    }

    expect(report.mock.calls).toEqual([
      [{ message: '1 of 200 files', increment: 0 }],
      [{ message: '100 of 200 files', increment: 50 }],
    ]);
  });

  describe('where there is no trash', () => {
    beforeEach(() => {
      find({ unused: [one, two] });
      choose(0, 1);
      remove.mockImplementation((_uri, { useTrash } = { useTrash: false }) =>
        useTrash ? Promise.reject(new Error('no trash')) : Promise.resolve()
      );
    });

    it('deletes nothing without asking', async () => {
      await cleanUp(options);

      expect(notify.confirm).toHaveBeenCalledWith(
        expect.stringContaining('2 of the images'),
        expect.objectContaining({ yesText: 'Delete', noText: 'Keep' })
      );
      expect(remove).toHaveBeenCalledTimes(2);
      expect(told()).toEqual([]);
    });

    it('deletes the images when the answer is yes', async () => {
      notify.confirm.mockResolvedValue(true);

      await cleanUp(options);

      expect(remove.mock.calls.slice(2)).toEqual([[one.uri], [two.uri]]);
      expect(told()).toEqual(['Images deleted: 2']);
    });

    it('leaves an image alone that has changed while the question was open', async () => {
      notify.confirm.mockImplementation(() => {
        find({ unused: [one, { ...two, modified: two.modified + 1 }] });
        return Promise.resolve(true);
      });

      await cleanUp(options);

      expect(remove.mock.calls.slice(2)).toEqual([[one.uri]]);
      expect(told()).toEqual([
        'Images left alone, because they have been changed or mentioned since: 1',
        'Images deleted: 1',
      ]);
    });

    it('goes on after one that cannot be deleted, and says so', async () => {
      notify.confirm.mockResolvedValue(true);
      remove.mockImplementation((uri: vscode.Uri, trash?: object) =>
        trash !== undefined || uri === one.uri
          ? Promise.reject(new Error('in use'))
          : Promise.resolve()
      );

      await cleanUp(options);

      expect(told()).toEqual(['Images deleted: 1']);
      expect(notify.warn).toHaveBeenCalledWith('Images that could not be deleted: 1', {
        wait: false,
      });
    });
  });
});
