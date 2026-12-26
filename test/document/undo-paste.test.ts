/**
 * Taking a paste back
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as vscode from 'vscode';
import type { PasteTrace, ProcessedImage } from '../../src/core/types';
import { TextPlaces } from '../../src/document/text-places';
import { undoPaste } from '../../src/document/undo-paste';
import { fingerprintOf } from '../../src/image/fingerprint';
import { toImageFile } from '../../src/image/image-file';
import { change, createDocument, openDocuments, type TestDocument } from '../helpers/document';
import { fileSystemError } from '../helpers/remote-machine';
import { fileUri, remoteUri } from '../helpers/uri';

const FOLDER = fileUri('/workspace');
const DOCUMENT = fileUri('/workspace/docs/a.md');

const SAVED = Buffer.from('what was saved');

function savedAs(name: string): ProcessedImage {
  return {
    ...toImageFile(fileUri(`/workspace/.clipshot/${name}`), FOLDER),
    fileSize: SAVED.length,
    fingerprint: fingerprintOf(SAVED),
    format: 'png',
    dimensions: null,
  };
}

function linkTo(name: string): string {
  return `![${name}](../.clipshot/${name})`;
}

describe('undoPaste', () => {
  const ask = vi.fn<(question: string, yes: string) => Promise<boolean>>();
  const stat = vi.fn();
  const readFile = vi.fn();
  const remove = vi.fn();

  /** A paste that nobody has followed, by default. */
  function traceOf(changes: Partial<PasteTrace> = {}): PasteTrace {
    const text = changes.text ?? linkTo('shot.png');
    return {
      document: DOCUMENT,
      text,
      replaced: [''],
      places: new TextPlaces(DOCUMENT, text),
      saved: [savedAs('shot.png')],
      ...changes,
    };
  }

  /** Paste an image into a document, over what is between `|` and `|`. */
  function paste(marked: string, text = linkTo('shot.png')): { document: TestDocument; trace: PasteTrace } {
    const parts = marked.split('|');
    const document = open(parts.join(''));
    const selected = parts.filter((_part, index) => index % 2 === 1);
    const trace = traceOf({ text, replaced: selected });
    let start = 0;
    change(
      document,
      ...parts.flatMap((part, index): [number, number, string][] => {
        const from = start;
        start += part.length;
        return index % 2 === 1 ? [[from, start, text]] : [];
      })
    );
    return { document, trace };
  }

  /** Type something else in the place of a text that is there once. */
  function type(document: TestDocument, from: string, to: string): void {
    const start = document.getText().indexOf(from);
    expect(start).toBeGreaterThanOrEqual(0);
    change(document, [start, start + from.length, to]);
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
    stat.mockResolvedValue({ size: SAVED.length });
    readFile.mockResolvedValue(SAVED);
    remove.mockResolvedValue(undefined);
    Object.assign(vscode.workspace.fs, { stat, readFile, delete: remove });
  });

  it('takes the text out of the document, and puts the image into the trash', async () => {
    const document = open(`# Title\n\nSee ${linkTo('shot.png')} for more\n`);

    expect(await undoPaste(traceOf(), ask)).toBeUndefined();

    expect(document.getText()).toBe('# Title\n\nSee  for more\n');
    expect(deleted()).toEqual(['shot.png']);
    expect(ask).not.toHaveBeenCalled();
  });

  it('brings back what was selected, at every cursor', async () => {
    const { document, trace } = paste('|one|, ||\n|three\nlines|');

    await undoPaste(trace, ask);

    expect(document.getText()).toBe('one, \nthree\nlines');
    expect(deleted()).toEqual(['shot.png']);
  });

  it('takes the text out where it was pasted, whatever else has been written', async () => {
    const { document, trace } = paste('Title\n||\nend');
    change(document, [0, 0, 'Before\n']);
    type(document, 'end', 'The end');
    // Letter by letter, so that nothing tells it from the other one but the place
    change(document, [0, 0, linkTo('shot.png').slice(0, 9)]);
    change(document, [9, 9, linkTo('shot.png').slice(9)]);

    const leftover = await undoPaste(trace, ask);

    expect(document.getText()).toBe(`${linkTo('shot.png')}Before\nTitle\n\nThe end`);
    expect(leftover).toContain('./.clipshot/shot.png was kept');
    expect(deleted()).toEqual([]);
  });

  it('takes it out after the editor has taken it out and put it back', async () => {
    const { document, trace } = paste('a||b');
    type(document, linkTo('shot.png'), '');
    change(document, [1, 1, linkTo('shot.png')]);

    expect(await undoPaste(trace, ask)).toBeUndefined();

    expect(document.getText()).toBe('ab');
    expect(deleted()).toEqual(['shot.png']);
  });

  it('takes it out where it has been moved to', async () => {
    const { document, trace } = paste('||\n\nend');
    type(document, linkTo('shot.png'), '');
    change(document, [2, 2, linkTo('shot.png')]);

    expect(await undoPaste(trace, ask)).toBeUndefined();

    expect(document.getText()).toBe('\n\nend');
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

  const line = `${linkTo('shot.png')}\n`;
  const inAnotherSize = '<img src="../.clipshot/shot.png" width="200">';

  it.each<[string, (document: TestDocument) => void]>([
    [
      'the alternative text was typed over',
      (document) => type(document, '[shot.png]', '[Overview]'),
    ],
    ['the text was copied', (document) => change(document, [0, 0, line])],
    [
      'the text was copied, and typed over in the place it was pasted into',
      (document) => {
        change(document, [0, 0, line]);
        change(document, [line.length, 2 * line.length - 1, inAnotherSize]);
      },
    ],
    [
      'the text was typed over, and typed once more in another place',
      (document) => {
        type(document, linkTo('shot.png'), inAnotherSize);
        change(document, [0, 0, line]);
      },
    ],
  ])('leaves everything as it is when %s', async (_case, edit) => {
    const { document, trace } = paste('||\nend');
    edit(document);
    const text = document.getText();

    expect(await undoPaste(trace, ask)).toContain('Nothing was undone');

    expect(document.getText()).toBe(text);
    expect(deleted()).toEqual([]);
  });

  // A path alone can become another one by what is typed next to it
  it.each([
    ['another file', '||\n', '.bak'],
    ['a longer name', '||\n', '2'],
    ['a sentence that ends', '||\n', '. More', true],
    ['a text in another script', '||\n', 'を見る', true],
  ])('tells a path from %s', async (_case, marked, typed, isUndone = false) => {
    const { document, trace } = paste(marked, './.clipshot/shot.png');
    type(document, 'shot.png', `shot.png${typed}`);
    const text = document.getText();

    await undoPaste(trace, ask);

    expect(document.getText()).toBe(isUndone ? `${typed}\n` : text);
    expect(deleted()).toEqual(isUndone ? ['shot.png'] : []);
  });

  it('takes out a path that was joined to something from the start', async () => {
    const { document, trace } = paste('see||.', './.clipshot/shot.png');

    expect(await undoPaste(trace, ask)).toBeUndefined();

    expect(document.getText()).toBe('see.');
    expect(deleted()).toEqual(['shot.png']);
  });

  it('keeps an image that the document mentions in another way too', async () => {
    const { document, trace } = paste('|| and <img src="../.clipshot/shot.png">');

    const leftover = await undoPaste(trace, ask);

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
      stat.mockRejectedValue(fileSystemError('FileNotFound'));

      await undoPaste(traceOf({ document: uri }), ask);

      expect(ask).toHaveBeenCalledTimes(1);
      expect(vscode.workspace.openTextDocument).toHaveBeenCalledTimes(uri === DOCUMENT ? 1 : 0);
    });

    it.each([
      ['is there', () => stat.mockResolvedValue({ size: 1 })],
      ['cannot be reached', () => stat.mockRejectedValue(fileSystemError('Unavailable'))],
    ])('does not say so of a document that %s and does not open', async (_case, arrange) => {
      openDocuments();
      vi.mocked(vscode.workspace.openTextDocument).mockRejectedValue(new Error('busy'));
      arrange();
      ask.mockResolvedValue(true);

      await expect(undoPaste(traceOf(), ask)).rejects.toMatchObject({
        userMessage: expect.stringContaining('could not be opened') as string,
      });

      expect(ask).not.toHaveBeenCalled();
      expect(deleted()).toEqual([]);
    });
  });

  it('leaves the indentation alone that comes after a text with a line end', async () => {
    const text = '<img src="../.clipshot/shot.png">\n';
    // Nobody has followed it, so it is looked for
    const document = open(`Title\n${text}    code\n`);

    await undoPaste(traceOf({ text }), ask);

    expect(document.getText()).toBe('Title\n    code\n');
    expect(deleted()).toEqual(['shot.png']);
  });

  it('takes the indentation away that VS Code has given to what comes after', async () => {
    const text = '<img src="../.clipshot/shot.png">\n';
    const document = open(`  <div>\n    ${text}    code\n`);

    await undoPaste(traceOf({ text }), ask);

    expect(document.getText()).toBe('  <div>\n    code\n');
  });

  it('finds a text whose line ends the document has changed', async () => {
    const text = '<figure>\r\n<img src="../.clipshot/shot.png">\r\n</figure>';
    const document = open('Title\n\nend');
    const trace = traceOf({ text });
    change(document, [6, 6, text.replaceAll('\r\n', '\n')]);

    expect(await undoPaste(trace, ask)).toBeUndefined();

    expect(document.getText()).toBe('Title\n\nend');
    expect(deleted()).toEqual(['shot.png']);
  });

  it('keeps an image that is mentioned by the time it gets there', async () => {
    const text = `${linkTo('a.png')}\n${linkTo('b.png')}`;
    const { document, trace } = paste('||', text);
    remove.mockImplementationOnce(async () => {
      document.setText(`See ${linkTo('b.png')}`);
    });

    const leftover = await undoPaste(
      { ...trace, saved: [savedAs('a.png'), savedAs('b.png')] },
      ask
    );

    expect(leftover).toContain('./.clipshot/b.png was kept');
    expect(deleted()).toEqual(['a.png']);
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

    it('goes on after an image that it leaves, and says which one that is', async () => {
      const names = ['a.png', 'b.png', 'c.png'];
      const { trace } = paste('||', names.map(linkTo).join('\n'));
      readFile.mockImplementation(async (uri: vscode.Uri) =>
        uri.path.endsWith('c.png') ? SAVED : Buffer.from('edited')
      );

      const undoing = undoPaste({ ...trace, saved: names.map(savedAs) }, ask);

      const error = await undoing.catch((reason: unknown) => reason);
      expect(error).toMatchObject({
        userMessage: expect.stringMatching(/a\.png has been changed.*b\.png has been changed/s) as string,
      });
      expect(deleted()).toEqual(['a.png', 'b.png', 'c.png', 'c.png!']);
    });

    it('keeps one that has been changed since', async () => {
      open(linkTo('shot.png'));
      // Of the same size
      readFile.mockResolvedValue(Buffer.from('what was edited').subarray(0, SAVED.length));

      await expect(undoPaste(traceOf(), ask)).rejects.toMatchObject({
        userMessage: expect.stringContaining('has been changed since') as string,
      });

      expect(deleted()).toEqual(['shot.png']);
    });
  });
});
