/**
 * Integration tests for a paste in a remote window
 *
 * ClipShot runs where the clipboard is, and the workspace is on another
 * machine. The whole paste runs, with the files of that machine in memory.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import * as vscode from 'vscode';
import { createMockLogger } from '@kkdev92/vscode-ext-kit/testing';
import { getClipboardManager } from '../../src/clipboard/clipboard-manager';
import { ClipboardError } from '../../src/core/errors';
import type { PasteResult, PasteSurface } from '../../src/core/types';
import { clearSequenceCache } from '../../src/image/path-generator';
import { PasteHandler } from '../../src/keyboard/paste-handler';
import { createDocument } from '../helpers/document';
import { installEditorPaste, type EditorPasteLog } from '../helpers/editor-paste';
import { openRemoteWorkspace, type RemoteMachine } from '../helpers/remote-machine';
import { fileUri, remoteUri } from '../helpers/uri';
import { defaultConfig } from '../helpers/workspace';

vi.mock('../../src/clipboard/clipboard-manager', () => ({
  getClipboardManager: vi.fn(),
}));

const FOLDER = '/home/user/my project';

describe('A paste in a remote window', () => {
  let machine: RemoteMachine;
  let picture: Buffer;
  let sendText: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    clearSequenceCache();
    machine = openRemoteWorkspace(FOLDER);
    picture = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#ff0000' } })
      .png()
      .toBuffer();
    vi.mocked(getClipboardManager).mockReturnValue({
      getImageData: vi.fn().mockResolvedValue({ hasImage: true, hasText: false, imageBuffer: picture }),
      cleanup: vi.fn().mockResolvedValue(undefined),
    } as never);
    vi.mocked(vscode.env.clipboard.readText).mockResolvedValue('');
    sendText = vi.fn();
  });

  afterEach(() => {
    Object.assign(vscode.window, { activeTextEditor: undefined, activeTerminal: undefined });
    Object.assign(vscode.workspace, { workspaceFolders: undefined });
    Object.assign(vscode.env, { remoteName: undefined });
  });

  const paste = (surface: PasteSurface = 'editor'): Promise<PasteResult> =>
    new PasteHandler().handlePaste(
      { ...defaultConfig(), fileName: { pattern: 'shot_${seq3}', sequenceDigits: 3 } },
      createMockLogger(vi),
      surface
    );

  const useTerminal = (shell: string | undefined): void => {
    Object.assign(vscode.window, { activeTerminal: { sendText, state: { shell } } });
  };

  const pasteIntoEditor = (
    uri: vscode.Uri,
    content: Parameters<typeof installEditorPaste>[0]['content'] = {
      files: [{ mimeType: 'image/png', data: picture }],
    }
  ): Promise<EditorPasteLog> => {
    const document = createDocument(uri, 'markdown');
    Object.assign(vscode.window, { activeTextEditor: { document } });
    return installEditorPaste({ content, document });
  };

  it('saves the image on the other machine, and links to it from there', async () => {
    const log = await pasteIntoEditor(remoteUri(`${FOLDER}/docs/guide.md`));

    const result = await paste();

    expect(result).toMatchObject({ success: true, destination: 'editor' });
    expect(log.inserted).toEqual(['![shot_001.png](../.clipshot/shot_001.png)']);
    const files = machine.files();
    expect(Object.keys(files)).toEqual([`${FOLDER}/.clipshot/shot_001.png`]);
    expect(await sharp(files[`${FOLDER}/.clipshot/shot_001.png`]).metadata()).toMatchObject({
      format: 'png',
      width: 1,
    });
    expect(result.saved?.[0]?.relativePath).toBe('./.clipshot/shot_001.png');
  });

  it('gives an AI tool the path that is right where the tool runs', async () => {
    useTerminal('claude');

    const result = await paste('terminal');

    expect(result.destination).toBe('terminal-paste');
    expect(sendText).toHaveBeenCalledExactlyOnceWith(
      `\x1b[200~"${FOLDER}/.clipshot/shot_001.png"\x1b[201~`,
      false
    );
    expect(Object.keys(machine.files())).toEqual([`${FOLDER}/.clipshot/shot_001.png`]);
  });

  it('types the path from the workspace folder for a shell', async () => {
    useTerminal('bash');

    const result = await paste('terminal');

    expect(result.destination).toBe('terminal');
    expect(sendText).toHaveBeenCalledExactlyOnceWith('./.clipshot/shot_001.png', false);
  });

  it('refers to an image that is in the workspace already', async () => {
    machine.put(`${FOLDER}/pictures/a.png`);
    const log = await pasteIntoEditor(remoteUri(`${FOLDER}/docs/guide.md`), {
      uriList: [remoteUri(`${FOLDER}/pictures/a.png`).toString()],
    });

    const result = await paste();

    expect(result.linked?.map((image) => image.relativePath)).toEqual(['./pictures/a.png']);
    expect(log.inserted).toEqual(['![a.png](../pictures/a.png)']);
    expect(Object.keys(machine.files())).toEqual([`${FOLDER}/pictures/a.png`]);
  });

  it('copies an image over that was copied on this machine', async () => {
    const elsewhere = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'clipshot-remote-'));
    try {
      const uri = fileUri(path.join(elsewhere, 'photo.png'));
      const log = await pasteIntoEditor(remoteUri(`${FOLDER}/README.md`), {
        uriList: [uri.toString()],
        files: [{ mimeType: 'image/png', data: picture, uri }],
      });

      const result = await paste();

      expect(result.saved).toHaveLength(1);
      expect(log.inserted).toEqual(['![shot_001.png](./.clipshot/shot_001.png)']);
      expect(machine.files()[`${FOLDER}/.clipshot/shot_001.png`]).toEqual(picture);
    } finally {
      await fs.rm(elsewhere, { recursive: true, force: true });
    }
  });

  // In a browser, and where ClipShot is installed on the remote machine only,
  // it runs there: away from the clipboard
  it.each([
    ['on the remote machine', 2, 'codespaces', 'install ClipShot on your own computer'],
    ['on this machine', 1, 'codespaces', 'No clipboard tool'],
    ['on this machine, without a remote one', 2, undefined, 'No clipboard tool'],
  ])('says what to do when the clipboard cannot be read %s', async (_name, kind, remoteName, expected) => {
    vi.mocked(vscode.extensions.getExtension).mockReturnValue({ extensionKind: kind } as never);
    Object.assign(vscode.env, { remoteName });
    const cleanup = vi.fn().mockResolvedValue(undefined);
    vi.mocked(getClipboardManager).mockReturnValue({
      getImageData: vi.fn().mockRejectedValue(new ClipboardError('gone', 'No clipboard tool was found')),
      cleanup,
    } as never);
    useTerminal('bash');

    const result = await paste('terminal');

    expect(result.success).toBe(false);
    expect(result.error).toContain(expected);
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('does not look for an image that VS Code could not read where the clipboard is not', async () => {
    vi.mocked(vscode.extensions.getExtension).mockReturnValue({ extensionKind: 2 } as never);
    Object.assign(vscode.env, { remoteName: 'codespaces' });
    const log = await pasteIntoEditor(remoteUri(`${FOLDER}/README.md`), {
      files: [{ mimeType: 'image/png', data: Buffer.alloc(0) }],
    });

    const result = await paste();

    expect(result).toEqual({ success: false, error: 'Failed to process image' });
    expect(log.inserted).toEqual([]);
    expect(getClipboardManager).not.toHaveBeenCalled();
  });

  it('says why nothing is saved through a link', async () => {
    machine.put(`${FOLDER}/.clipshot`, { type: 'link', to: '/mnt/shots' });
    useTerminal('bash');

    const result = await paste('terminal');

    expect(result.success).toBe(false);
    expect(result.error).toContain('".clipshot" is a symbolic link');
    expect(sendText).not.toHaveBeenCalled();
    expect(machine.files()).toEqual({});
  });
});
