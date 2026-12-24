/**
 * The documents that are shown from the package
 *
 * On the way into the package, a relative link gets the address of the
 * repository in front of it, and so does code that looks like a link. Such a
 * sample has to be written as `<code>![alt]&#40;path)</code>`.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');

/** What the packaging tool takes for a link. It does not know what is code. */
const LINK =
  /\[(?:[^\][]*|!\[[^\][]*\]\([^)]+\))\]\(([^)]+)\)|<(?:img|video)[^>]+src=["']([/.\w\s#-]+)["']/g;

describe.each(['README.md', 'CHANGELOG.md'])('%s', (name) => {
  it('has a file behind everything that looks like a relative link', () => {
    const text = readFileSync(join(root, name), 'utf8');
    const targets = [...text.matchAll(LINK)].map(([, link, source]) => link ?? source ?? '');

    expect(targets).not.toEqual([]);
    expect(
      targets.filter((target) => !/^(?:\w+:|#)/.test(target) && !existsSync(join(root, target)))
    ).toEqual([]);
  });
});
