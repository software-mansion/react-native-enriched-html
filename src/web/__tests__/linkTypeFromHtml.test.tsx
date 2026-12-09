import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { EnrichedBold } from '../formats/EnrichedBold';
import { EnrichedItalic } from '../formats/EnrichedItalic';
import { EnrichedCode } from '../formats/EnrichedCode';
import { EnrichedImage } from '../formats/EnrichedImage';
import { EnrichedMention } from '../formats/EnrichedMention';
import { EnrichedLink } from '../formats/EnrichedLink';
import { EnrichedTextInput } from '../EnrichedTextInput';
import type { EnrichedTextInputInstance } from '../../types';

jest.mock('../EnrichedText.css', () => ({}));

const URL = 'https://example.com';
const link = (text = URL, href = URL) => `<a href="${href}">${text}</a>`;

type LinkType = 'auto' | 'manual';

// The same cases are expected to give the same link types on iOS and Android.
const CASES: Array<[string, string, LinkType]> = [
  ['alone in a paragraph', `<p>${link()}</p>`, 'auto'],
  ['between spaces', `<p>a ${link()} b</p>`, 'auto'],
  ['inside bold, between spaces', `<p>a <b>${link()}</b> b</p>`, 'auto'],
  ['text differs from href', `<p>${link('example')}</p>`, 'manual'],
  [
    'href only partly matches',
    `<p>${link('see example.com', 'see example.com')}</p>`,
    'manual',
  ],
  ['text touching before', `<p>foo${link()}</p>`, 'manual'],
  ['text touching after', `<p>${link()}bar</p>`, 'manual'],
  ['in brackets', `<p>(${link()})</p>`, 'manual'],
  ['bold text touching', `<p><b>foo</b>${link()}</p>`, 'manual'],
  ['touching through a bold wrapper', `<p><b>${link()}</b>bar</p>`, 'manual'],
  [
    'image touching',
    `<p><img src="https://example.com/a.png">${link()}</p>`,
    'manual',
  ],
  [
    'mention touching',
    `<p><mention text="@ann" indicator="@">@ann</mention>${link()}</p>`,
    'manual',
  ],
  ['inline code touching', `<p><code>x</code>${link()}</p>`, 'manual'],
  [
    'inline code ending in a space before it',
    `<p><code>x </code>${link()}</p>`,
    'auto',
  ],
  [
    'image inside bold touching',
    `<p><b><img src="https://example.com/a.png"></b>${link()}</p>`,
    'manual',
  ],
];

function linkTypesIn(html: string, linkRegex?: RegExp | null): LinkType[] {
  const editor = new Editor({
    extensions: [
      Document,
      Paragraph,
      Text,
      EnrichedBold,
      EnrichedItalic,
      EnrichedCode,
      EnrichedImage,
      EnrichedMention,
      EnrichedLink.configure({ getLinkRegex: () => linkRegex }),
    ],
    content: html,
  });
  const types: LinkType[] = [];
  editor.state.doc.descendants((node) => {
    const mark = node.marks.find((m) => m.type.name === 'link');
    if (mark) types.push(mark.attrs.auto ? 'auto' : 'manual');
  });
  editor.destroy();
  return types;
}

describe('link type guessed from HTML', () => {
  test.each(CASES)('%s', (_, html, expected) => {
    expect(linkTypesIn(html)).toEqual([expected]);
  });

  test('a disabled linkRegex makes every link manual', () => {
    expect(linkTypesIn(`<p>${link()}</p>`, null)).toEqual(['manual']);
  });

  test('a custom linkRegex has to match the whole href', () => {
    const issue = (id: string) => link(id, id);
    expect(linkTypesIn(`<p>${issue('issue-12')}</p>`, /issue-\d+/)).toEqual([
      'auto',
    ]);
    expect(linkTypesIn(`<p>${issue('issue-12x')}</p>`, /issue-\d+/)).toEqual([
      'manual',
    ]);
  });

  test('a lazy custom linkRegex can still match the whole href', () => {
    const url = 'https://example.com/path';
    expect(linkTypesIn(`<p>${link(url, url)}</p>`, /https?:\/\/\S+?/)).toEqual([
      'auto',
    ]);
  });

  test('a custom linkRegex with a shorter alternative first matches the whole href', () => {
    const url = 'foo.com/path';
    expect(
      linkTypesIn(`<p>${link(url, url)}</p>`, /foo\.com|foo\.com\/path/g)
    ).toEqual(['auto']);
  });
});

describe('EnrichedTextInput keeps links that touch other text', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function mount(defaultValue?: string) {
    const ref = createRef<EnrichedTextInputInstance>();
    act(() => {
      root.render(<EnrichedTextInput ref={ref} defaultValue={defaultValue} />);
    });
    // TipTap emits `create` on a timeout once the view is mounted.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    return ref.current!;
  }

  const KEPT = [
    `<html><p>foo${link()}bar</p></html>`,
    `<html><p>(${link()})</p></html>`,
    `<html><p><b>foo</b>${link()}</p></html>`,
    `<html><p>a ${link()} b</p></html>`,
  ];

  test.each(KEPT)('from defaultValue: %s', async (html) => {
    const input = await mount(html);
    expect(await input.getHTML()).toBe(html);
  });

  test.each(KEPT)('from setValue: %s', async (html) => {
    const input = await mount();
    await act(async () => input.setValue(html));
    expect(await input.getHTML()).toBe(html);
  });

  test('keeps a link set inside a word after a reload', async () => {
    const first = await mount('<html><p>foobar</p></html>');
    await act(async () => first.setLink(3, 3, URL, URL));
    const saved = await first.getHTML();
    expect(saved).toBe(`<html><p>foo${link()}bar</p></html>`);

    const second = await mount(saved);
    expect(await second.getHTML()).toBe(saved);
  });
});

describe('EnrichedTextInput autolinks only whole words', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function htmlAfterSetValue(text: string, linkRegex?: RegExp) {
    const ref = createRef<EnrichedTextInputInstance>();
    act(() => {
      root.render(<EnrichedTextInput ref={ref} linkRegex={linkRegex} />);
    });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    await act(async () => ref.current!.setValue(`<html><p>${text}</p></html>`));
    return ref.current!.getHTML();
  }

  // The same cases are expected to give the same links on iOS and Android.
  const LIVE: Array<[string, string, string]> = [
    ['a full URL', `a ${URL} b`, `a ${link()} b`],
    [
      'a bare domain',
      'a example.com b',
      `a ${link('example.com', 'example.com')} b`,
    ],
    [
      'an upper-case URL',
      'HTTPS://EXAMPLE.COM',
      link('HTTPS://EXAMPLE.COM', 'HTTPS://EXAMPLE.COM'),
    ],
    ['a URL with trailing punctuation', `${URL},`, `${URL},`],
    ['a URL in brackets', `(${URL})`, `(${URL})`],
    ['a URL glued to text', `see:${URL}`, `see:${URL}`],
  ];

  test('a URL glued to an image', async () => {
    const img = '<img src="https://example.com/a.png" width="10" height="10">';
    expect(await htmlAfterSetValue(`${img}${URL}`)).not.toContain('<a ');
  });

  test('keeps a link glued to an image inside bold', async () => {
    const img = '<img src="https://example.com/a.png" width="10" height="10">';
    expect(await htmlAfterSetValue(`<b>${img}</b>${link()}`)).toContain(link());
  });

  test('a URL glued to inline code', async () => {
    expect(await htmlAfterSetValue(`<code>x</code>${URL}`)).not.toContain(
      '<a '
    );
  });

  test('a URL after inline code ending in a space', async () => {
    expect(await htmlAfterSetValue(`<code>x </code>${URL}`)).toContain(
      `</code>${link()}`
    );
  });

  test('keeps an automatic link after inline code ending in a space', async () => {
    const html = `<code>x </code>${link()}`;
    expect(await htmlAfterSetValue(html)).toBe(`<html><p>${html}</p></html>`);
  });

  test.each(LIVE)('%s', async (_, text, expected) => {
    expect(await htmlAfterSetValue(text)).toBe(
      `<html><p>${expected}</p></html>`
    );
  });

  test('a custom linkRegex has to match the whole word', async () => {
    expect(await htmlAfterSetValue('issue-12 x', /issue-\d+/)).toBe(
      `<html><p>${link('issue-12', 'issue-12')} x</p></html>`
    );
    expect(await htmlAfterSetValue('see-issue-12 x', /issue-\d+/)).toBe(
      '<html><p>see-issue-12 x</p></html>'
    );
  });
});
