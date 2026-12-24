/**
 * The variables of a save directory and of a file name
 *
 * The ones for the document have the names VS Code gives them in
 * `markdown.copyFiles.destination`, which says where the images go that VS Code
 * itself copies.
 */

import * as path from 'path';
import * as vscode from 'vscode';
import {
  VARIABLE,
  type DOCUMENT_VARIABLES,
  type FOLDER_VARIABLES,
  type TIME_VARIABLES,
} from '../core/constants';
import { ConfigurationError } from '../core/errors';
import { pathInside } from './image-file';

/** What each variable stands for. */
export type Variables<Name extends string = string> = Readonly<Record<Name, string>>;

type DocumentVariable = (typeof DOCUMENT_VARIABLES)[number];

/** The date and the time, in the parts that names are put together from. */
export function timeVariables(date: Date): Variables<(typeof TIME_VARIABLES)[number]> {
  const twoDigits = (value: number): string => String(value).padStart(2, '0');
  return {
    yyyy: String(date.getFullYear()),
    MM: twoDigits(date.getMonth() + 1),
    dd: twoDigits(date.getDate()),
    HH: twoDigits(date.getHours()),
    mm: twoDigits(date.getMinutes()),
    ss: twoDigits(date.getSeconds()),
  };
}

/**
 * The name of a document, and where in the workspace folder it is
 *
 * @param document - The file that is pasted into. A terminal has none, and an
 *   untitled document has no name to keep yet: all variables are empty then
 * @param folder - The workspace folder that the image goes into
 */
export function documentVariables(
  document: vscode.Uri | undefined,
  folder: vscode.Uri
): Variables<DocumentVariable | (typeof FOLDER_VARIABLES)[number]> {
  const { base, name, ext } = path.posix.parse(document?.path ?? '');
  const way = document === undefined ? undefined : pathInside(folder, document);
  return {
    documentBaseName: withoutLooseEnd(name),
    documentFileName: withoutLooseEnd(base),
    documentExtName: ext.slice(1),
    documentRelativeDirName: path.posix.dirname(way ?? '').replace(/^\.$/, ''),
  };
}

/**
 * Windows drops dots and spaces at the end of a folder name, and the image
 * would not be where its link says
 */
function withoutLooseEnd(name: string): string {
  return name.replace(/(?<![.\s])[.\s]+$/, '');
}

/** Puts in what the variables stand for. One that is not known stays as it is. */
export function fillIn(pattern: string, variables: Variables): string {
  return pattern.replace(VARIABLE, (variable, name: string) =>
    Object.hasOwn(variables, name) ? (variables[name] ?? '') : variable
  );
}

/**
 * The directory that the setting means, from the workspace folder
 *
 * A part that comes out empty is left out: for a document in the workspace
 * folder itself, `${documentRelativeDirName}/images` is `images`.
 *
 * @throws ConfigurationError for a variable that is not known, before there is
 *   a folder with `${` in its name
 */
export function resolveDirectory(setting: string, variables: Variables): string {
  const unknown = [...setting.matchAll(VARIABLE)].find(
    ([, name]) => name === undefined || !Object.hasOwn(variables, name)
  )?.[0];
  if (unknown !== undefined) {
    throw new ConfigurationError(
      `Unknown variable in the save directory: ${unknown}`,
      ['saveDirectory'],
      vscode.l10n.t(
        'The save directory contains {0}, which is not a variable ClipShot knows',
        unknown
      )
    );
  }
  return fillIn(setting.replace(/\\/g, '/'), variables)
    .split('/')
    .filter((part) => part !== '')
    .join('/');
}
