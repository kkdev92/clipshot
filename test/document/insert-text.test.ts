/**
 * The reference to an image, for the document it goes into
 *
 * Which characters a link needs escaped, and that the result reaches the file,
 * is checked with real parsers in test/integration/paste-references.test.ts.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as vscode from 'vscode';
import type { ExtensionConfig, ImageFile } from '../../src/core/types';
import { fileUriOf, needsDimensions, referTo } from '../../src/document/insert-text';
import { toImageFile } from '../../src/image/image-file';
import { createDocument, createPlace } from '../helpers/document';
import { fileUri, remoteUri } from '../helpers/uri';
import { defaultConfig } from '../helpers/workspace';

const IMAGE: ImageFile = toImageFile(
  fileUri('/workspace/.clipshot/image_001.png'),
  fileUri('/workspace')
);

const PATH = './.clipshot/image_001.png';
const MARKDOWN = '![image_001.png](./.clipshot/image_001.png)';
const HTML = '<img src="./.clipshot/image_001.png" alt="image_001.png" />';

function insertAs(
  format: ExtensionConfig['insert']['format'],
  overrides: Partial<ExtensionConfig['insert']> = {}
): ExtensionConfig['insert'] {
  return { ...defaultConfig().insert, format, altLiteral: 'a picture', ...overrides };
}

function documentOf(
  languageId: string,
  uri: { scheme: string; fsPath: string } = fileUri('/workspace/README.md'),
  isUntitled = false
): vscode.TextDocument {
  return createDocument(uri as vscode.Uri, languageId, isUntitled);
}

/** The text for one image. */
function formatReference(
  image: ImageFile,
  insert: ExtensionConfig['insert'],
  document?: vscode.TextDocument
): string {
  return referTo([image], insert, { document }).text;
}

describe('referTo', () => {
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

  it('has no character in a link that divides the cells of a table', () => {
    const image = toImageFile(remoteUri('/home/a|b.png'), remoteUri('/home'));

    expect(
      formatReference(image, insertAs('markdown'), documentOf('markdown', remoteUri('/home/a.md')))
    ).toBe('![a\\|b.png](./a%7Cb.png)');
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
    ['a file below the root', fileUri('/workspace/docs/a.md'), '../.clipshot/image_001.png'],
    ['an old revision of a file', { scheme: 'git', fsPath: '/workspace/docs/a.md' }, PATH],
    ['a file on another machine', remoteUri('/workspace/docs/a.md'), PATH],
  ])('links from %s', (_name, uri, target) => {
    expect(formatReference(IMAGE, insertAs('auto'), documentOf('markdown', uri))).toBe(
      `![image_001.png](${target})`
    );
  });

  // The paths of the other machine are not written the way of this one, and
  // the tests run on Windows as well as on Linux and macOS
  describe('in a remote window', () => {
    const inFolder = (folder: string, name: string, authority?: string): ImageFile =>
      toImageFile(remoteUri(`${folder}/${name}`, authority), remoteUri(folder, authority));

    it.each([
      ['the root', '/home/user/project/README.md', './.clipshot/a%20b.png'],
      ['a folder below', '/home/user/project/docs/guide/a.md', '../../.clipshot/a%20b.png'],
      ['the folder of the image', '/home/user/project/.clipshot/a.md', './a%20b.png'],
    ])('links from a document in %s', (_name, documentPath, target) => {
      const image = inFolder('/home/user/project', '.clipshot/a b.png');

      expect(formatReference(image, insertAs('auto'), documentOf('markdown', remoteUri(documentPath)))).toBe(
        `![a b.png](${target})`
      );
    });

    it('links between two folders of a Windows machine, and with a file URL between two drives', () => {
      const image = inFolder('/c:/work/one', 'shots/a b.png');
      const linkFrom = (documentPath: string): string =>
        formatReference(image, insertAs('auto'), documentOf('markdown', remoteUri(documentPath)));

      expect(linkFrom('/C:/work/two/a.md')).toBe('![a b.png](../one/shots/a%20b.png)');
      expect(linkFrom('/d:/notes/a.md')).toBe('![a b.png](file:///c:/work/one/shots/a%20b.png)');
    });

    it.each([
      ['a document of this machine', fileUri('/home/user/project/docs/a.md')],
      ['a document on a third machine', remoteUri('/home/user/project/docs/a.md', 'ssh-remote+other')],
    ])('gives %s the path in the workspace', (_name, uri) => {
      const image = inFolder('/home/user/project', '.clipshot/a.png');

      expect(formatReference(image, insertAs('auto'), documentOf('markdown', uri))).toBe(
        '![a.png](./.clipshot/a.png)'
      );
    });
  });
});

/** The text for `images` at the `|` in a document, or in place of what is between two of them. */
function pasteAt(
  languageId: string,
  marked: string,
  overrides: Partial<ExtensionConfig['insert']> = {},
  images: Parameters<typeof referTo>[0] = [IMAGE]
): ReturnType<typeof referTo> {
  const place = createPlace(fileUri('/workspace/docs/a.txt'), languageId, marked);
  return referTo(images, insertAs('auto', overrides), place);
}

const UP = '../.clipshot/image_001.png';
const OTHER = toImageFile(fileUri('/workspace/my shots/a [b].png'), fileUri('/workspace'));

describe('referTo, in the format of the document', () => {
  it.each([
    ['mdx', `![image_001.png](${UP})`],
    ['quarto', `![image_001.png](${UP})`],
    ['rmd', `![image_001.png](${UP})`],
    ['prompt', `![image_001.png](${UP})`],
    ['instructions', `![image_001.png](${UP})`],
    ['chatagent', `![image_001.png](${UP})`],
    ['skill', `![image_001.png](${UP})`],
    ['asciidoc', `image::${UP}[image_001.png]`],
    ['restructuredtext', `.. image:: ${UP}\n   :alt: image_001.png`],
    ['latex', `\\includegraphics{${UP}}`],
    ['tex', `\\includegraphics{${UP}}`],
    ['typst', `#image("${UP}", alt: "image_001.png")`],
  ])('is an image of %s', (language, expected) => {
    expect(pasteAt(language, '|').text).toBe(expected);
  });

  it.each([
    ['asciidoc', 'image::../my shots/a %5Bb%5D.png[a [b].png]'],
    ['restructuredtext', '.. image:: ../my\\ shots/a\\ [b].png\n   :alt: a [b].png'],
    ['latex', '\\includegraphics{../my shots/a [b].png}'],
    ['typst', '#image("../my shots/a [b].png", alt: "a [b].png")'],
  ])('writes a path with spaces and brackets the way %s reads it', (language, expected) => {
    expect(pasteAt(language, '|', {}, [OTHER]).text).toBe(expected);
  });

  it('is an image within the line in AsciiDoc, where the line or its paragraph goes on', () => {
    const inline = `image:${UP}[image_001.png]`;
    expect(pasteAt('asciidoc', 'See | for more').text).toBe(inline);
    expect(pasteAt('asciidoc', 'A paragraph\n|').text).toBe(inline);
    expect(pasteAt('asciidoc', 'A paragraph\n\n  |  \nMore').text).toBe(`image::${UP}[image_001.png]`);
    expect(pasteAt('asciidoc', 'See |', {}, [OTHER]).text).toBe(
      'image:../my shots/a %5Bb%5D.png[a [b\\].png]'
    );
  });

  it.each([
    // In front of the bracket or the quote, a backslash would escape it
    ['See |C:\\shots\\|', `image:${UP}[C:\\shots\\ ]`],
    ['See |Shots, in C:\\|', `image:${UP}["Shots, in C:\\ "]`],
    ['|Shots, in C:\\|', `image::${UP}["Shots, in C:\\ "]`],
    // Anywhere else it is a character like any other
    ['See |C:\\shots [1]|', `image:${UP}[C:\\shots [1\\]]`],
    // The text would be no more than what is in the single quotes
    ["|'Save' button|", `image::${UP}["'Save' button"]`],
  ])('has a text in AsciiDoc that ends where it should: %s', (marked, expected) => {
    expect(pasteAt('asciidoc', marked).text).toBe(expected);
  });

  it.each([
    ['a line of its own', 'Text\n\n|\n\nText', '', ''],
    ['the end of a paragraph', 'Text|\n\nText', '\n\n', ''],
    ['the start of one', '|Text', '', '\n\n'],
    ['the middle of a line', 'Text | text', '\n\n', '\n\n'],
    ['the line between two others', 'Text\n|\nText', '\n', '\n'],
  ])('puts an empty line around a directive on %s', (_case, marked, above, below) => {
    expect(pasteAt('restructuredtext', marked).text).toBe(
      `${above}.. image:: ${UP}\n   :alt: image_001.png${below}`
    );
  });

  it('has no option for an alternative text that is empty', () => {
    const insert = { altSource: 'literal', altLiteral: '' } as const;
    expect(pasteAt('restructuredtext', '|', insert).text).toBe(`.. image:: ${UP}`);
  });

  it('keeps several images apart', () => {
    expect(pasteAt('asciidoc', '|', {}, [IMAGE, IMAGE]).text).toBe(
      `image::${UP}[image_001.png]\nimage::${UP}[image_001.png]`
    );
    const directive = `.. image:: ${UP}\n   :alt: image_001.png`;
    expect(pasteAt('restructuredtext', 'Text|', {}, [IMAGE, IMAGE]).text).toBe(
      `\n\n${directive}\n${directive}`
    );
  });
});

describe('referTo, where a reference has been started', () => {
  it.each([
    ['markdown', '![Overview](|)', UP],
    ['markdown', '![Overview](|', UP],
    ['markdown', '![Overview](<|>)', UP],
    ['markdown', '![Overview](|../old.png|)', UP],
    ['markdown', '<img alt="Overview" src="|" />', UP],
    ['html', "<img src='|../old.png|'>", UP],
    ['html', '<img src = "|" alt="">', UP],
    ['html', "<img SRC= '|../old.png|'>", UP],
    ['asciidoc', 'See image:|[Overview]', UP],
    ['asciidoc', 'image::|[]', UP],
    ['restructuredtext', '.. figure:: |', UP],
    ['latex', '  \\includegraphics[width=\\linewidth]{|}', UP],
    ['typst', '#figure(image("|"))', UP],
  ])('is only the path, in %s: %s', (language, marked, expected) => {
    expect(pasteAt(language, marked).text).toBe(expected);
  });

  it('writes the path the way it has to be there', () => {
    expect(pasteAt('markdown', '![a](|)', {}, [OTHER]).text).toBe('../my%20shots/a%20[b].png');
    expect(pasteAt('restructuredtext', '.. image:: |', {}, [OTHER]).text).toBe(
      '../my\\ shots/a\\ [b].png'
    );
  });

  it('does not end a value in single quotes early', () => {
    const image = toImageFile(fileUri("/workspace/O'Brien.png"), fileUri('/workspace'));

    expect(pasteAt('html', "<img src='|'>", {}, [image]).text).toBe('../O&#39;Brien.png');
    expect(pasteAt('html', '<img src="|">', {}, [image]).text).toBe("../O'Brien.png");
  });

  it('is only the path whatever format or template is set', () => {
    expect(pasteAt('markdown', '![a](|)', { format: 'html' }).text).toBe(UP);
    expect(pasteAt('markdown', '![a](|)', { template: 'x' }).text).toBe(UP);
  });

  it('goes by the end of the line up to the cursor only', () => {
    expect(pasteAt('markdown', '![a](b) |').text).toBe(`![image_001.png](${UP})`);
    expect(pasteAt('markdown', `${'x'.repeat(5000)}](|`).text).toBe(UP);
  });

  it('is whole references for several images', () => {
    expect(pasteAt('markdown', '![a](|)', {}, [IMAGE, IMAGE]).text).toContain('\n');
  });
});

describe('referTo, in place of something selected', () => {
  it.each([
    ['markdown', '|System overview|', `![System overview](${UP})`],
    ['markdown', '| TCP/IP [layers] |', `![TCP/IP \\[layers\\]](${UP})`],
    ['markdown', '|![Old \\[1\\]](../old (1).png)|', `![Old \\[1\\]](${UP})`],
    ['markdown', '|![A \\| B](../old.png)|', `![A \\| B](${UP})`],
    ['markdown', '|![](../old.png)|', `![](${UP})`],
    ['markdown', '|<img src="a.png" alt="A &amp; B">|', `![A & B](${UP})`],
    ['html', '|<img alt=\'A &amp; B\' src="a.png">|', `<img src="${UP}" alt="A &amp; B" />`],
    ['asciidoc', 'See |a, b|', `image:${UP}["a, b"]`],
    ['restructuredtext', '|Overview|', `.. image:: ${UP}\n   :alt: Overview`],
    ['latex', '|Overview|', `\\includegraphics[alt={Overview}]{${UP}}`],
    ['typst', '|the "core"|', `#image("${UP}", alt: "the \\"core\\"")`],
  ])('takes it for the alternative text, in %s: %s', (language, marked, expected) => {
    expect(pasteAt(language, marked).text).toBe(expected);
  });

  it.each([
    ['nothing but spaces', '|  |'],
    ['a path', '|../old/picture|'],
    ['the name of an image', '|my picture.PNG|'],
    ['an address', '|see https://example.com/a|'],
    ['a tag', '|<video controls>|'],
    ['several lines', '|One\nTwo|'],
    ['a long passage', `|${'word '.repeat(150)}|`],
    ['an image in AsciiDoc', '|image::old.png[Old]|'],
    ['an image in LaTeX', '|\\includegraphics{old}|'],
    ['an image in Typst', '|#image("old", alt: "Old")|'],
  ])('does not take %s for it', (_case, marked) => {
    expect(pasteAt('markdown', marked).text).toBe(`![image_001.png](${UP})`);
  });

  it('is the path alone where there is no alternative text', () => {
    expect(pasteAt('typescript', '|name|').text).toBe(PATH);
  });

  it('does not describe several images with it', () => {
    expect(pasteAt('markdown', '|Overview|', {}, [IMAGE, IMAGE]).text).not.toContain('Overview');
  });
});

describe('referTo, with a template', () => {
  const image = { ...OTHER, dimensions: { width: 640, height: 480 } };

  it('fills it in', () => {
    const template =
      '<Image src="${url}" alt="${alt}" width={${width}} height={${height}} /> ${path} ${workspacePath} ${fileName} ${other}';
    expect(pasteAt('typescriptreact', '|', { template }, [image]).text).toBe(
      '<Image src="../my%20shots/a%20[b].png" alt="a [b].png" width={640} height={480} /> ' +
        '../my shots/a [b].png ./my shots/a [b].png a [b].png ${other}'
    );
  });

  it('comes before the format, and is only for documents', () => {
    const insert = insertAs('html', { template: 'T' });
    expect(referTo([IMAGE], insert, { document: documentOf('markdown') }).text).toBe('T');
    expect(referTo([IMAGE], insert).text).toBe(HTML);
  });

  it('takes the alternative text as it is, wherever it is', () => {
    const template = '${alt} | ${alt}';
    expect(pasteAt('vue', '|the ${path}|', { template }).text).toBe('the ${path} | the ${path}');
  });

  it('leaves out a size that is not known', () => {
    expect(pasteAt('vue', '|', { template: '[${width}x${height}]' }).text).toBe('[x]');
  });

  it.each([
    [null, false],
    ['${alt}', false],
    ['${width}', true],
    ['a ${height}', true],
  ])('says for %j whether the size is asked for: %j', (template, expected) => {
    expect(needsDimensions(insertAs('auto', { template }))).toBe(expected);
  });
});

describe('referTo, with the alternative text selected', () => {
  const selectAlt = { selectAlt: true };

  it.each([
    ['markdown', '|', '![${1:image_001.png}](../.clipshot/image_001.png)'],
    ['latex', '|', '\\\\includegraphics[alt={${1:image_001.png}\\}]{../.clipshot/image_001.png\\}'],
    ['restructuredtext', 'a|', '\n\n.. image:: ../.clipshot/image_001.png\n   :alt: ${1:image_001.png}'],
  ])('is a snippet in %s', (language, marked, expected) => {
    const { snippet } = pasteAt(language, marked, selectAlt);
    expect(snippet?.value).toBe(expected);
  });

  it('goes on to the next image', () => {
    const { snippet, text } = pasteAt('markdown', '|', selectAlt, [IMAGE, OTHER]);
    expect(snippet?.value).toBe(
      '![${1:image_001.png}](../.clipshot/image_001.png)\n' +
        '![${2:a \\\\[b\\\\].png}](../my%20shots/a%20[b].png)'
    );
    expect(text).toContain('\n');
  });

  it('is not one where there is nothing to select', () => {
    expect(pasteAt('typescript', '|', selectAlt).snippet).toBeUndefined();
    expect(pasteAt('markdown', '![a](|)', selectAlt).snippet).toBeUndefined();
    expect(pasteAt('vue', '|', { ...selectAlt, template: '${path}' }).snippet).toBeUndefined();
  });

  it('leaves the words alone that were selected before', () => {
    expect(pasteAt('markdown', '|Overview|', selectAlt)).toEqual({ text: `![Overview](${UP})` });
  });

  it('is off unless it is asked for', () => {
    expect(pasteAt('markdown', '|').snippet).toBeUndefined();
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
