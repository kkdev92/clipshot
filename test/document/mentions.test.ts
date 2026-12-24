/**
 * Which images a text mentions
 */

import { describe, it, expect } from 'vitest';
import { MentionSearch } from '../../src/document/mentions';

function mentions(text: string, ...names: string[]): string[] {
  const search = new MentionSearch(names);
  search.read(text);
  return names.filter((name) => search.has(name));
}

describe('MentionSearch', () => {
  it.each([
    ['a Markdown link', '![x](./.clipshot/shot_001.png)', 'shot_001.png'],
    ['an attribute', '<img src="../a/shot_001.png">', 'shot_001.png'],
    ['a path of Windows', 'images\\shot_001.png', 'shot_001.png'],
    ['an import', "import a from './shot_001.png';", 'shot_001.png'],
    ['a fragment behind it', '![x](a.svg#part)', 'a.svg'],
    ['a sentence without spaces', '画面はshot_001.pngです', 'shot_001.png'],
    ['a name with other letters', '![x](./図/画面.png)', '画面.png'],
    ['another case', '![x](Shot_001.PNG)', 'shot_001.png'],
    ['an encoded space', '![x](./my%20shot%20%281%29.png)', 'my shot (1).png'],
    ['a space as it is', 'image::my shot (1).png[]', 'my shot (1).png'],
    ['an escaped space', '.. image:: my\\ shot.png', 'my shot.png'],
    ['encoded letters', '![x](./%E5%9B%B3.png)', '図.png'],
    ['an entity', '<img src="a&amp;b.png">', 'a&b.png'],
    ['the escapes of JSON', String.raw`{ "image": "images/\u753B\u9762 1.png" }`, '画面 1.png'],
    ['a pair of them for one letter', String.raw`"images/\ud83d\ude80.png"`, '🚀.png'],
    ['a name that only looks like one', String.raw`"images\\u753b.png"`, 'u753b.png'],
    ['a string that goes on in a new line', String.raw`"Images:\nshot_001.png"`, 'shot_001.png'],
    ['a string with a tab in it', String.raw`"1\tshot_001.png"`, 'shot_001.png'],
    ['a path that looks like that', String.raw`images\new.png`, 'new.png'],
    ['numbers for the letters', '<img src="&#x753B;&#38754;.png">', '画面.png'],
    ['a letter and its accent as a number', '<img src="cafe&#769;.png">', 'café.png'],
    ['a number that is no letter', '<img src="&#9999999;a.png">', 'a.png'],
    ['a percent sign in the name', '![x](a%2520b.png)', 'a%20b.png'],
    ['a percent sign as it is', 'open a%20b.png', 'a%20b.png'],
    ['LaTeX, which adds the extension', '\\includegraphics[width=2cm]{figs/shot_001}', 'shot_001.png'],
    ['two ways to write a letter', '![x](caf\u0065\u0301.png)', 'caf\u00e9.png'],
  ])('finds a name in %s', (_case, text, name) => {
    expect(mentions(text, name)).toEqual([name]);
  });

  it.each([
    ['is the end of another one', '![x](screenshot_001.png)', 'shot_001.png'],
    ['is the start of another one', '![x](shot_001.png2)', 'shot_001.png'],
    ['has another extension', '![x](shot_001.jpg)', 'shot_001.png'],
    ['is only there without its extension', 'See shot_001', 'shot_001.png'],
    ['is not there', '', 'shot_001.png'],
  ])('does not find a name that %s', (_case, text, name) => {
    expect(mentions(text, name)).toEqual([]);
  });

  it('goes on from text to text, until every name has been found', () => {
    const search = new MentionSearch(['a.png', 'b.png', 'c d.png']);

    search.read('a.png');
    search.read('b.png');
    expect(search.isDone).toBe(false);
    expect(search.has('c d.png')).toBe(false);

    search.read('c d.png');
    expect(search.isDone).toBe(true);
  });

  it('tells apart names that end the same', () => {
    expect(mentions('one 1.png', 'one 1.png', 'two 1.png')).toEqual(['one 1.png']);
  });

  it('has nothing to look for without names', () => {
    const search = new MentionSearch([]);
    search.read('a.png');
    expect(search.isDone).toBe(true);
  });

  // A minified file or a drawing is one long line. A search that starts over at
  // every character would take many times the limit, on a fast computer too.
  it.each([
    ['of the characters names are made of', 'a'.repeat(100_000)],
    ['of extensions', '.png'.repeat(100_000)],
    ['of escapes', '%20'.repeat(33_000)],
    ['of numbers', '&#'.repeat(50_000)],
    ['of backslashes', '\\'.repeat(100_000)],
    ['of braces', `\\include${'{'.repeat(100_000)}`],
  ])('is quick with a long line %s', (_case, text) => {
    const started = performance.now();
    expect(mentions(text, 'my shot.png', 'shot_001.png')).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
