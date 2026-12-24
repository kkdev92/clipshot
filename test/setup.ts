/**
 * Global test setup
 *
 * Replaces the `vscode` module with the mock suite published by
 * @kkdev92/vscode-ext-kit, so unit tests can import extension code without
 * an extension host. It covers what ClipShot touches —
 * `window.activeTextEditor`, `workspace.workspaceFolders` and
 * `env.clipboard` included — so test files can assign to those directly
 * instead of composing their own mock. What it leaves out is added here:
 * pasting into an editor, the addresses of files, and a few smaller things.
 */

import { vi } from 'vitest';
import { createVSCodeMock } from '@kkdev92/vscode-ext-kit/testing';
import { addBasics } from './helpers/basics';
import { addPasteApi } from './helpers/editor-paste';
import { addUris } from './helpers/uri';

vi.mock('vscode', () => addUris(addPasteApi(addBasics(createVSCodeMock(vi)))));
