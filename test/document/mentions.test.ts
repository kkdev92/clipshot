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
    ['an entity with a name', '<img src="./O&apos;Brien.png">', "O'Brien.png"],
    ['an entity for a letter', '<img src="./caf&eacute;.png">', 'caf\u00e9.png'],
    ['an entity for a capital letter', '<img src="./&Eacute;t&eacute;.png">', '\u00c9t\u00e9.png'],
    ['several of them in a row', '<img src="./a&lpar;&copy;&rpar;.png">', 'a(\u00a9).png'],
    ['an entity for a character of two parts', '<img src="./a&ThickSpace;b.png">', 'a\u205f\u200ab.png'],
    ['entities for the dot and the underscore', '<img src="./shot&lowbar;001&period;png">', 'shot_001.png'],
    ['an entity for a percent sign', '<img src="./a&percnt;20b.png">', 'a b.png'],
    ['an entity in an encoded link', '![x](./my%20shot&#32;%281%29.png)', 'my shot (1).png'],
    ['a string of JSON with a link in it', String.raw`"![x](my\u002520shot.png)"`, 'my shot.png'],
    ['a name that looks like an entity, encoded', '![x](./a%26amp;b.png)', 'a&amp;b.png'],
    ['a name that looks like a number, encoded', '![x](./x%26#65;.png)', 'x&#65;.png'],
    ['a name that looks encoded, with an escaped space', String.raw`.. image:: kitten\ %20dog.png`, 'kitten %20dog.png'],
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
    ['has other letters around an entity', '<img src="./a&eacute;b.png">', 'a\u00e9c.png'],
    ['has more in the place of an entity', '<img src="./a&eacute;b.png">', 'a123b.png'],
    ['only ends like one with an entity', '<img src="./&eacute;-shot_001.png">', 'shot_001.png'],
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

  it('finds every file that LaTeX can take for a name without an extension', () => {
    const names = ['shot.png', 'shot.jpg', 'other.png'];
    expect(mentions('\\includegraphics{figs/shot}', ...names)).toEqual(['shot.png', 'shot.jpg']);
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
    ['of entities', '&eacute;'.repeat(12_000)],
    ['of names with entities', '&eacute;a&eacute;.png'.repeat(5_000)],
    ['of all the escapes', String.raw`%20&eacute;\u0041\\\n&#65;.png`.repeat(4_000)],
    ['of backslashes', '\\'.repeat(100_000)],
    ['of braces', `\\include${'{'.repeat(100_000)}`],
  ])('is quick with a long line %s', (_case, text) => {
    const started = performance.now();
    expect(mentions(text, 'my shot.png', 'shot_001.png')).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
