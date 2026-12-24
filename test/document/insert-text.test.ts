/**
 * The reference to an image, for the document it goes into
 *
 * Which characters a link needs escaped, and that the result reaches the file,
 * is checked with real parsers in test/integration/paste-references.test.ts.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as vscode from 'vscode';
import type { ExtensionConfig, ImageFile } from '../../src/core/types';
import { fileUriOf, formatReference } from '../../src/document/insert-text';
import { createDocument } from '../helpers/editor-paste';

const IMAGE: ImageFile = {
  absolutePath: '/workspace/.clipshot/image_001.png',
  relativePath: './.clipshot/image_001.png',
  fileName: 'image_001.png',
};

const PATH = './.clipshot/image_001.png';
const MARKDOWN = '![image_001.png](./.clipshot/image_001.png)';
const HTML = '<img src="./.clipshot/image_001.png" alt="image_001.png" />';

function insertAs(
  format: ExtensionConfig['insert']['format'],
  overrides: Partial<ExtensionConfig['insert']> = {}
): ExtensionConfig['insert'] {
  return { format, altSource: 'filename', altLiteral: 'a picture', ...overrides };
}

function documentOf(
  languageId: string,
  uri: { scheme: string; fsPath: string } = { scheme: 'file', fsPath: '/workspace/README.md' },
  isUntitled = false
): vscode.TextDocument {
  return createDocument(uri as vscode.Uri, languageId, isUntitled);
}

describe('formatReference', () => {
  it.each([
    ['markdown', MARKDOWN],
    ['html', HTML],
    ['typescript', PATH],
    ['python', PATH],
    ['plaintext', PATH],
    ['', PATH],
  ])('goes by the language %j when set to auto', (language, expected) => {
    expect(formatReference(IMAGE, insertAs('auto'), documentOf(language))).toBe(expected);
  });

  it('is the plain path without a document', () => {
    expect(formatReference(IMAGE, insertAs('auto'))).toBe(PATH);
  });

  it.each([
    ['path', PATH],
    ['markdown', MARKDOWN],
    ['html', HTML],
  ] as const)('is %s in every language when set to it', (format, expected) => {
    expect(formatReference(IMAGE, insertAs(format), documentOf('typescript'))).toBe(expected);
    expect(formatReference(IMAGE, insertAs(format), documentOf('markdown'))).toBe(expected);
  });

  it('takes the alt text from the settings when asked to', () => {
    const insert = insertAs('markdown', { altSource: 'literal' });

    expect(formatReference(IMAGE, insert, documentOf('markdown'))).toBe(
      '![a picture](./.clipshot/image_001.png)'
    );
  });

  it.each([
    ['a file in a remote workspace', { scheme: 'vscode-remote', fsPath: '/workspace/docs/a.md' }, '../.clipshot/image_001.png'],
    ['an old revision of a file', { scheme: 'git', fsPath: '/workspace/docs/a.md' }, PATH],
  ])('links from %s', (_name, uri, target) => {
    expect(formatReference(IMAGE, insertAs('auto'), documentOf('markdown', uri))).toBe(
      `![image_001.png](${target})`
    );
  });
});

describe('fileUriOf', () => {
  const notebookUri = { scheme: 'file', fsPath: '/workspace/docs/plot.ipynb' } as vscode.Uri;
  const cellUri = { scheme: 'vscode-notebook-cell', fsPath: '/workspace/docs/plot.ipynb' };

  beforeEach(() => {
    (vscode.workspace as unknown as { notebookDocuments: unknown[] }).notebookDocuments = [];
  });

  it('is the document itself for a file', () => {
    const document = documentOf('markdown');

    expect(fileUriOf(document)).toBe(document.uri);
  });

  it('is the notebook for a cell of one', () => {
    const cell = documentOf('markdown', cellUri);
    (vscode.workspace as unknown as { notebookDocuments: unknown[] }).notebookDocuments = [
      { uri: { fsPath: '/workspace/other.ipynb' }, getCells: () => [{ document: documentOf('python', cellUri) }] },
      { uri: notebookUri, getCells: () => [{ document: documentOf('python', cellUri) }, { document: cell }] },
    ];

    expect(fileUriOf(cell)).toBe(notebookUri);
  });

  it('is the cell when its notebook is gone', () => {
    const cell = documentOf('markdown', cellUri);

    expect(fileUriOf(cell)).toBe(cell.uri);
  });
});
