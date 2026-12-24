/**
 * The variables of a save directory and of a file name
 */

import { describe, it, expect } from 'vitest';
import type * as vscode from 'vscode';
import { ConfigurationError, getUserErrorMessage } from '../../src/core/errors';
import {
  documentVariables,
  fillIn,
  resolveDirectory,
  timeVariables,
} from '../../src/image/variables';
import { fileUri, remoteUri } from '../helpers/uri';

const FOLDER = fileUri('/project');

describe('timeVariables', () => {
  it('gives every part the length it always has', () => {
    expect(timeVariables(new Date(2026, 0, 5, 7, 8, 9))).toEqual({
      yyyy: '2026',
      MM: '01',
      dd: '05',
      HH: '07',
      mm: '08',
      ss: '09',
    });
  });
});

describe('documentVariables', () => {
  it('names a document, and the directory it is in', () => {
    expect(documentVariables(fileUri('/project/docs/setup/guide.md'), FOLDER)).toEqual({
      documentBaseName: 'guide',
      documentFileName: 'guide.md',
      documentExtName: 'md',
      documentRelativeDirName: 'docs/setup',
    });
  });

  it('has no directory for a document in the workspace folder itself', () => {
    expect(documentVariables(fileUri('/project/README.ja.md'), FOLDER)).toEqual({
      documentBaseName: 'README.ja',
      documentFileName: 'README.ja.md',
      documentExtName: 'md',
      documentRelativeDirName: '',
    });
  });

  it('has no directory for a document outside of the workspace folder', () => {
    const { documentBaseName, documentRelativeDirName } = documentVariables(
      fileUri('/elsewhere/notes.md'),
      FOLDER
    );
    expect(documentBaseName).toBe('notes');
    expect(documentRelativeDirName).toBe('');
  });

  it('keeps a directory whose name only starts like the way out of the folder', () => {
    expect(
      documentVariables(fileUri('/project/..drafts/a.md'), FOLDER).documentRelativeDirName
    ).toBe('..drafts');
  });

  it('is empty without a document', () => {
    expect(Object.values(documentVariables(undefined, FOLDER))).toEqual(['', '', '', '']);
  });

  it.each([
    ['a dot at the end', '/project/what....md', 'what'],
    ['a space at the end', '/project/what .md', 'what'],
    ['nothing but dots', '/project/...md', ''],
    ['a name that starts with a dot', '/project/.prettierrc', '.prettierrc'],
  ])('leaves out what a folder on Windows cannot end in: %s', (_case, file, expected) => {
    const uri = { ...remoteUri(file), scheme: 'file', authority: '' } as vscode.Uri;
    expect(documentVariables(uri, FOLDER).documentBaseName).toBe(expected);
  });

  it('reads the path of a document on another machine the way that machine does', () => {
    expect(
      documentVariables(remoteUri('/srv/app/docs/a.md'), remoteUri('/srv/app'))
        .documentRelativeDirName
    ).toBe('docs');
  });
});

describe('fillIn', () => {
  it('puts in the values, wherever and however often they are asked for', () => {
    expect(fillIn('${a}-${b}/${a}', { a: '1', b: '2' })).toBe('1-2/1');
  });

  it('leaves a variable it does not know', () => {
    expect(fillIn('${a}_${seq3}_${toString}', { a: '1' })).toBe('1_${seq3}_${toString}');
  });

  it('takes a value as it is', () => {
    expect(fillIn('${a}', { a: '$& $1 ${b}', b: 'no' })).toBe('$& $1 ${b}');
  });
});

describe('resolveDirectory', () => {
  it('leaves a directory without variables as it is', () => {
    expect(resolveDirectory('.clipshot', {})).toBe('.clipshot');
  });

  it('leaves out a part that has come out empty', () => {
    expect(resolveDirectory('${dir}/images', { dir: '' })).toBe('images');
    expect(resolveDirectory('a/${dir}/b/', { dir: '' })).toBe('a/b');
    expect(resolveDirectory('${dir}', { dir: '' })).toBe('');
  });

  it('takes both kinds of separators in the setting', () => {
    expect(resolveDirectory('docs\\${name}\\images', { name: 'guide' })).toBe('docs/guide/images');
  });

  it.each(['${documentDirName}', '${seq3}', '${}', '${constructor}'])(
    'refuses %s, and says so',
    (variable) => {
      let error: unknown;
      try {
        resolveDirectory(`images/${variable}`, { documentBaseName: 'guide' });
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ConfigurationError);
      expect(getUserErrorMessage(error)).toContain(variable);
    }
  );
});
