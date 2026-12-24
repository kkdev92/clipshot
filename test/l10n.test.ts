/**
 * The texts for the user, and their translations
 *
 * VS Code shows the English text where a translation is missing, and the key
 * itself where a text of the manifest is. Neither is an error anywhere, so
 * nothing else would tell.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');

function readJson(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, name), 'utf8')) as Record<string, unknown>;
}

/** Everything in a text that matches, each once. */
function partsOf(text: unknown, pattern: RegExp): string[] {
  return [...new Set(String(text).match(pattern))].sort();
}

/** The first argument of every call of `l10n.t` in the source. */
function messagesInSource(): { messages: Set<string>; unreadable: string[] } {
  const messages = new Set<string>();
  const unreadable: string[] = [];
  const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' });
  for (const file of files.filter((name) => name.endsWith('.ts'))) {
    const text = readFileSync(join(root, 'src', file), 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && /\bl10n\s*\.\s*t$/.test(node.expression.getText())) {
        const [message] = node.arguments;
        if (message !== undefined && ts.isStringLiteralLike(message)) {
          messages.add(message.text);
        } else {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart());
          unreadable.push(`${file}:${String(line + 1)}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { messages, unreadable };
}

describe('the texts of the source', () => {
  const { messages, unreadable } = messagesInSource();
  const japanese = readJson('l10n/bundle.l10n.ja.json');

  it('are written where they are used, which is where VS Code looks them up from', () => {
    expect(messages.size).toBeGreaterThan(50);
    expect(unreadable).toEqual([]);
  });

  it('are all translated, and nothing else is', () => {
    expect(Object.keys(japanese).sort()).toEqual([...messages].sort());
  });

  it('keep their values in the translation', () => {
    for (const [message, translation] of Object.entries(japanese)) {
      expect(partsOf(translation, /\{\d\}/g), message).toEqual(partsOf(message, /\{\d\}/g));
    }
  });
});

describe('the texts of the manifest', () => {
  const manifest = readFileSync(join(root, 'package.json'), 'utf8');
  const english = readJson('package.nls.json');
  const japanese = readJson('package.nls.ja.json');

  it('are all there, in both languages, and nothing else is', () => {
    const used = [...manifest.matchAll(/"%([^"%]+)%"/g)].map(([, key]) => key).sort();
    expect(used.length).toBeGreaterThan(50);
    expect(Object.keys(english).sort()).toEqual(used);
    expect(Object.keys(japanese).sort()).toEqual(used);
  });

  it('name the same variables and settings in the translation', () => {
    const names = /`\$\{\w+\}|`#[\w.]+#`/g;
    for (const [key, text] of Object.entries(english)) {
      expect(partsOf(japanese[key], names), key).toEqual(partsOf(text, names));
    }
  });

  it('link to settings that exist', () => {
    const { contributes } = JSON.parse(manifest) as {
      contributes: { configuration: { properties: object }[] };
    };
    const settings = contributes.configuration.flatMap(({ properties }) => Object.keys(properties));
    const linked = Object.values(english).flatMap((text) =>
      [...String(text).matchAll(/`#(clipshot\.[\w.]+)#`/g)].map(([, name]) => name)
    );
    expect(linked.length).toBeGreaterThan(10);
    expect(linked.filter((name) => !settings.includes(name!))).toEqual([]);
  });
});
