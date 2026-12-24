/**
 * package.json against what `src` declares.
 *
 * VS Code reads the manifest before any extension code runs, so the two cannot
 * become one file — but the overlap between them is small, mechanical, and
 * exactly the kind of thing that drifts silently: an id, a type, a default, an
 * enum member. Nothing else in this suite would notice. A failure here names
 * every disagreement at once and prints the JSON to paste, so the fix is always
 * "update the manifest".
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { assertManifestMatches } from '@kkdev92/vscode-ext-kit/testing';
import { describe, expect, it } from 'vitest';

import { MARKETPLACE_ID } from '../src/core/constants';
import { FORMAT_OF_LANGUAGE } from '../src/document/formats';
import { EnableInTerminal, FindUnusedImages, PasteImage } from '../src/extension';
import { Settings } from '../src/config/schema';

const manifest: unknown = JSON.parse(
  readFileSync(join(__dirname, '..', 'package.json'), 'utf8')
);

const SHORTCUT = {
  command: PasteImage.descriptor.id,
  key: 'ctrl+shift+v',
  mac: 'cmd+shift+v',
};

/**
 * The keybindings, in the order they have to be written.
 *
 * `assertManifestMatches` does not look at keybindings — reasonably, since a
 * keybinding is normally presentation. These are not: they are how the paste
 * command learns where the focus is, because VS Code exposes no runtime API
 * for that and `window.activeTextEditor` answers a different question.
 *
 * The order is load-bearing. VS Code weights an extension's keybindings by
 * their index in this array and resolves from the highest weight down, taking
 * the first whose `when` clause holds. The one for Markdown therefore comes
 * after the one for every editor. Swap entries, drop a `when`, or change the
 * `args` and `Ctrl+Shift+V` in a terminal goes quietly back to writing into a
 * background editor, which is the bug in issue #69. Nothing else in this suite
 * would see it.
 *
 * What the clauses leave out is what VS Code does with the same keys: with
 * ClipShot turned off, in a chat, in the preview of a Markdown document, and in
 * a notebook with a cell selected rather than edited.
 *
 * The command id is deliberately the same in all of them. VS Code checks
 * `terminal.integrated.commandsToSkipShell` against the id a keybinding
 * resolves to, so keeping it means the entry ClipShot wrote once in 0.6.0
 * still covers the terminal route — no second migration of anyone's settings.
 */
const EXPECTED_KEYBINDINGS = [
  {
    ...SHORTCUT,
    when:
      'config.clipshot.enabled && !editorTextFocus && !terminalFocus && !chatInputHasFocus' +
      ' && (!notebookEditorFocused || inputFocus)' +
      " && activeCustomEditorId != 'vscode.markdown.preview.editor'",
    args: { surface: 'other' },
  },
  {
    ...SHORTCUT,
    when: 'config.clipshot.enabled && editorTextFocus',
    args: { surface: 'editor' },
  },
  {
    ...SHORTCUT,
    when:
      'config.clipshot.enabled && editorTextFocus && !notebookEditorFocused' +
      ' && resourceLangId =~ /^(markdown|prompt|instructions|chatagent|skill)$/',
    args: { surface: 'editor', whenNoImage: 'preview' },
  },
  {
    ...SHORTCUT,
    when: 'config.clipshot.enabled && terminalFocus',
    args: { surface: 'terminal' },
  },
];

describe('package.json', () => {
  it('declares what src declares', () => {
    // Including the three nullable settings. `resize.preset` defaults to null,
    // so its manifest type has to be `["string","null"]` — which is compared
    // here as it is written, rather than normalised away first. `engines`
    // holds engines.vscode to the floor of the kit this extension is built on.
    assertManifestMatches(manifest, {
      settings: [Settings],
      commands: [PasteImage, EnableInTerminal, FindUnusedImages],
      engines: true,
    });
  });

  it('asks to run next to the clipboard, which is not where a remote workspace is', () => {
    const { extensionKind } = manifest as { extensionKind?: unknown };
    expect(extensionKind).toEqual(['ui', 'workspace']);
  });

  it('is known to VS Code by the name src looks itself up with', () => {
    const { publisher, name } = manifest as { publisher: string; name: string };
    expect(`${publisher}.${name}`).toBe(MARKETPLACE_ID);
  });

  // Pasting works in every document. An entry in the menu of each would be in
  // the way in code, where hardly anybody pastes an image.
  it('has a menu entry in the documents that have a way to show an image', () => {
    const { contributes } = manifest as {
      contributes: { menus: Record<string, { command: string; when: string }[]> };
    };
    expect(contributes.menus['editor/context']).toEqual([
      {
        command: PasteImage.descriptor.id,
        when:
          'config.clipshot.enabled && !editorReadonly && resourceLangId =~ ' +
          `/^(${[...FORMAT_OF_LANGUAGE.keys()].join('|')})$/`,
        group: '9_cutcopypaste@5',
      },
    ]);
    expect(contributes.menus['terminal/context']).toEqual([
      { command: PasteImage.descriptor.id, when: 'config.clipshot.enabled', group: '3_edit@3' },
    ]);
  });

  // VS Code shows the settings of a section that is titled like the extension
  // right below its name. Any other title becomes a heading of its own.
  it('has the settings that belong to no section below its own name', () => {
    const { displayName, contributes } = manifest as {
      displayName: string;
      contributes: { configuration: { title: string }[] };
    };
    expect(contributes.configuration[0]?.title).toBe(displayName);
  });

  it('says that it runs in the Agents window', () => {
    // VS Code does not start an extension with code there unless it is told to
    const { capabilities } = manifest as { capabilities: { agentsWindow?: unknown } };
    expect(capabilities.agentsWindow).toEqual({ supported: true });
  });

  it('contributes the keybindings that say where the focus is', () => {
    const { contributes } = manifest as { contributes: { keybindings?: unknown } };
    expect(contributes.keybindings).toEqual(EXPECTED_KEYBINDINGS);
  });
});
