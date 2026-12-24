/**
 * Taking a paste back
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as vscode from 'vscode';
import type { PasteTrace, ProcessedImage } from '../../src/core/types';
import { undoPaste } from '../../src/document/undo-paste';
import { toImageFile } from '../../src/image/image-file';
import { createDocument, openDocuments, type TestDocument } from '../helpers/document';
import { fileUri, remoteUri } from '../helpers/uri';

const FOLDER = fileUri('/workspace');
const DOCUMENT = fileUri('/workspace/docs/a.md');

function savedAs(name: string): ProcessedImage {
  const image = toImageFile(fileUri(`/workspace/.clipshot/${name}`), FOLDER);
  return { ...image, fileSize: 100, format: 'png', dimensions: null };
}

function linkTo(name: string): string {
  return `![${name}](../.clipshot/${name})`;
}

describe('undoPaste', () => {
  const ask = vi.fn<(question: string, yes: string) => Promise<boolean>>();
  const stat = vi.fn();
  const remove = vi.fn();

  function traceOf(changes: Partial<PasteTrace> = {}): PasteTrace {
    return {
      document: DOCUMENT,
      text: linkTo('shot.png'),
      replaced: [''],
      saved: [savedAs('shot.png')],
      ...changes,
    };
  }

  function open(text: string): TestDocument {
    const document = createDocument(DOCUMENT, 'markdown', false, text);
    openDocuments(document);
    return document;
  }

  /** What was put into the trash, or deleted where there is none. */
  function deleted(): string[] {
    return remove.mock.calls.map(([uri, options]) => {
      const name = (uri as vscode.Uri).path.split('/').pop() ?? '';
      return (options as { useTrash?: boolean } | undefined)?.useTrash === true ? name : `${name}!`;
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    ask.mockResolvedValue(false);
    stat.mockResolvedValue({ size: 100 });
    remove.mockResolvedValue(undefined);
    Object.assign(vscode.workspace.fs, { stat, delete: remove });
  });

  it('takes the text out of the document, and puts the image into the trash', async () => {
    const document = open(`# Title\n\nSee ${linkTo('shot.png')} for more\n`);

    expect(await undoPaste(traceOf(), ask)).toBeUndefined();

    expect(document.getText()).toBe('# Title\n\nSee  for more\n');
    expect(deleted()).toEqual(['shot.png']);
    expect(ask).not.toHaveBeenCalled();
  });

  it('brings back what was selected, at every cursor', async () => {
    const document = open(`${linkTo('shot.png')}, ${linkTo('shot.png')}\n${linkTo('shot.png')}`);

    await undoPaste(traceOf({ replaced: ['one', '', 'three\nlines'] }), ask);

    expect(document.getText()).toBe('one, \nthree\nlines');
    expect(deleted()).toEqual(['shot.png']);
  });

  it('finds a text of several lines, however they are indented and end', async () => {
    const text = '\n\n.. image:: a.png\n   :alt: a.png\n\n';
    const document = open(
      '  Text\r\n  \r\n  .. image:: a.png\r\n     :alt: a.png\r\n  \r\n  more'
    );

    await undoPaste(traceOf({ text, saved: [savedAs('a.png')] }), ask);

    expect(document.getText()).toBe('  Textmore');
  });

  it('takes away all the images of a paste', async () => {
    const document = open(`${linkTo('a.png')}\n${linkTo('b.png')}\nrest`);

    await undoPaste(
      traceOf({
        text: `${linkTo('a.png')}\n${linkTo('b.png')}`,
        saved: [savedAs('a.png'), savedAs('b.png')],
      }),
      ask
    );

    expect(document.getText()).toBe('\nrest');
    expect(deleted()).toEqual(['a.png', 'b.png']);
  });

  it.each([
    ['the alternative text was typed over', '![Overview](../.clipshot/shot.png)'],
    ['the text was copied', `${linkTo('shot.png')} and ${linkTo('shot.png')}`],
  ])('leaves everything as it is when %s', async (_case, text) => {
    const document = open(text);

    expect(await undoPaste(traceOf(), ask)).toContain('Nothing was undone');

    expect(document.getText()).toBe(text);
    expect(deleted()).toEqual([]);
  });

  it('keeps an image that the document mentions in another way too', async () => {
    const document = open(`${linkTo('shot.png')} and <img src="../.clipshot/shot.png">`);

    const leftover = await undoPaste(traceOf(), ask);

    expect(document.getText()).toBe(' and <img src="../.clipshot/shot.png">');
    expect(leftover).toContain('./.clipshot/shot.png was kept');
    expect(deleted()).toEqual([]);
  });

  describe('when the document has nothing to do with the image any more', () => {
    it('asks before it deletes the image', async () => {
      open('Typed over');
      ask.mockResolvedValue(true);

      expect(await undoPaste(traceOf(), ask)).toBeUndefined();

      expect(ask).toHaveBeenCalledWith(expect.stringContaining('./.clipshot/shot.png?'), 'Delete');
      expect(deleted()).toEqual(['shot.png']);
    });

    it('deletes nothing when the answer is no', async () => {
      open('Typed over');

      expect(await undoPaste(traceOf(), ask)).toBeUndefined();

      expect(deleted()).toEqual([]);
    });

    it.each([
      ['is gone', DOCUMENT],
      ['was closed without being saved', { ...DOCUMENT, scheme: 'untitled' } as vscode.Uri],
    ])('asks as well when the document %s', async (_case, uri) => {
      openDocuments();
      vi.mocked(vscode.workspace.openTextDocument).mockRejectedValue(new Error('no such file'));

      await undoPaste(traceOf({ document: uri }), ask);

      expect(ask).toHaveBeenCalledTimes(1);
      expect(vscode.workspace.openTextDocument).toHaveBeenCalledTimes(uri === DOCUMENT ? 1 : 0);
    });
  });

  it('opens a document that has been closed', async () => {
    const document = open(linkTo('shot.png'));
    Object.assign(vscode.workspace, { textDocuments: [] });
    vi.mocked(vscode.workspace.openTextDocument).mockResolvedValue(document);

    await undoPaste(traceOf(), ask);

    expect(document.getText()).toBe('');
  });

  it('keeps the image when the text cannot be changed', async () => {
    open(linkTo('shot.png'));
    vi.mocked(vscode.workspace.applyEdit).mockResolvedValue(false);

    await expect(undoPaste(traceOf(), ask)).rejects.toMatchObject({
      userMessage: expect.stringContaining('could not be changed') as string,
    });

    expect(deleted()).toEqual([]);
  });

  it('has nothing to delete when the image is gone', async () => {
    const document = open(linkTo('shot.png'));
    stat.mockRejectedValue(new Error('no such file'));

    expect(await undoPaste(traceOf(), ask)).toBeUndefined();

    expect(document.getText()).toBe('');
    expect(deleted()).toEqual([]);
  });

  describe('where there is no trash', () => {
    beforeEach(() => {
      remove.mockImplementation((_uri, options?: { useTrash?: boolean }) =>
        options?.useTrash === true ? Promise.reject(new Error('no trash')) : Promise.resolve()
      );
    });

    it('deletes the image that was saved', async () => {
      const folder = remoteUri('/home/user');
      const uri = remoteUri('/home/user/shot.png');
      open(linkTo('shot.png'));

      await undoPaste(
        traceOf({ saved: [{ ...savedAs('shot.png'), ...toImageFile(uri, folder) }] }),
        ask
      );

      expect(deleted()).toEqual(['shot.png', 'shot.png!']);
    });

    it('keeps one that has been changed since', async () => {
      open(linkTo('shot.png'));
      stat.mockResolvedValue({ size: 101 });

      await expect(undoPaste(traceOf(), ask)).rejects.toMatchObject({
        userMessage: expect.stringContaining('has been changed since') as string,
      });

      expect(deleted()).toEqual(['shot.png']);
    });
  });
});
