import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EnrichedTextInput } from '../EnrichedTextInput';
import type { EnrichedTextInputInstance } from '../../types';

jest.mock('../EnrichedText.css', () => ({}));

const HREF = 'https://example.com';
const link = (text = HREF) => `<a href="${HREF}">${text}</a>`;

describe('EnrichedTextInput links whose text equals the url', () => {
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
    `<html><p>${link()}<i>bar</i></p></html>`,
    `<html><p>${link(`<b>${HREF}</b>`)}bar</p></html>`,
    `<html><p>a ${link()} b</p></html>`,
    `<html><p>${link()}</p></html>`,
  ];

  test.each(KEPT)('keeps the link from defaultValue: %s', async (html) => {
    const input = await mount(html);
    expect(await input.getHTML()).toBe(html);
  });

  test.each(KEPT)('keeps the link from setValue: %s', async (html) => {
    const input = await mount();
    await act(async () => input.setValue(html));
    expect(await input.getHTML()).toBe(html);
  });

  test('keeps a link nested in an inline tag that touches other text', async () => {
    const input = await mount(`<html><p><b>${link()}</b>bar</p></html>`);
    expect(await input.getHTML()).toBe(
      `<html><p>${link(`<b>${HREF}</b>`)}bar</p></html>`
    );
  });

  test('keeps a link set with setLink inside a word after reload', async () => {
    const first = await mount('<html><p>foobar</p></html>');
    await act(async () => first.setLink(3, 3, HREF, HREF));
    const saved = await first.getHTML();
    expect(saved).toBe(`<html><p>foo${link()}bar</p></html>`);

    const second = await mount(saved);
    expect(await second.getHTML()).toBe(saved);
  });
});
