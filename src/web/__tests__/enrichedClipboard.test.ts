import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import { EnrichedClipboardPlugin } from '../pmPlugins/EnrichedClipboardPlugin';
import { copyEnrichedTextSelection } from '../htmlExtensions/copyEnrichedTextSelection';
import { prepareHtmlForWeb } from '../normalization/prepareHtmlForWeb';
import { hasEnrichedClipboardMarker } from '../utils/enrichedClipboard';

describe('hasEnrichedClipboardMarker', () => {
  test.each([
    ['<p data-enriched-clipboard="">a</p>', true],
    ['<p data-enriched-clipboard>a</p>', true],
    ['<p class="x" data-enriched-clipboard="" >a</p>', true],
    ['<p>data-enriched-clipboard</p>', false],
    ['<p data-enriched-clipboard-other="">a</p>', false],
    ['<p data-pm-slice="1 1 []">a</p>', false],
  ])('%j is %s', (html, expected) => {
    expect(hasEnrichedClipboardMarker(html)).toBe(expected);
  });
});

describe('EnrichedClipboardPlugin', () => {
  test('marks the top-level elements of copied HTML only', () => {
    const editor = new Editor({
      extensions: [Document, Paragraph, Text, Bold, EnrichedClipboardPlugin],
      content: '<p>a <strong>b</strong></p><p>c</p>',
    });
    const { state } = editor.view;
    const { dom } = editor.view.serializeForClipboard(
      state.doc.slice(0, state.doc.content.size)
    );

    expect(dom.innerHTML).toMatch(
      /^<p data-enriched-clipboard="" data-pm-slice="[^"]*">a <strong>b<\/strong><\/p><p data-enriched-clipboard="">c<\/p>$/
    );
    // The value format is unaffected.
    expect(editor.getHTML()).not.toContain('data-enriched-clipboard');
    editor.destroy();
  });
});

describe('copyEnrichedTextSelection', () => {
  let container: HTMLDivElement;

  function copy(html: string, select: (range: Range) => void) {
    container.innerHTML = prepareHtmlForWeb(html, false);
    const range = document.createRange();
    select(range);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    const data: Record<string, string> = {};
    const clipboardData = {
      setData: (type: string, value: string) => (data[type] = value),
    } as unknown as DataTransfer;
    const copied = copyEnrichedTextSelection(container, clipboardData);
    return { copied, data };
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => container.remove());

  test('keeps the formatting around a selected word', () => {
    const { copied, data } = copy('<html><p>a <b>bold</b></p></html>', (r) => {
      const text = container.querySelector('b')!.firstChild!;
      r.setStart(text, 1);
      r.setEnd(text, 3);
    });

    expect(copied).toBe(true);
    expect(data['text/html']).toBe(
      '<p data-enriched-clipboard=""><b>ol</b></p>'
    );
    expect(data['text/plain']).toBe('ol');
  });

  test('keeps the state of partly selected checkboxes', () => {
    const { data } = copy(
      '<html><ul data-type="checkbox"><li checked>one</li><li>two</li></ul></html>',
      (r) => {
        const labels = container.querySelectorAll('label');
        r.setStart(labels[0]!.firstChild!, 1);
        r.setEnd(labels[1]!.firstChild!, 3);
      }
    );

    expect(data['text/html']).toBe(
      '<ul data-type="checkbox" data-enriched-clipboard="">' +
        '<li checked=""><label>ne</label></li>' +
        '<li><input type="checkbox"><label>two</label></li></ul>'
    );
  });

  test('leaves the default copy to a selection reaching outside', () => {
    const outside = document.createElement('p');
    outside.textContent = 'outside';
    document.body.appendChild(outside);

    const { copied } = copy('<html><p>inside</p></html>', (r) => {
      r.setStart(container.querySelector('p')!.firstChild!, 0);
      r.setEnd(outside.firstChild!, 3);
    });

    expect(copied).toBe(false);
    outside.remove();
  });

  test('leaves the default copy to a selection of several ranges', () => {
    // jsdom supports a single range only; Firefox allows several.
    const getSelection = jest
      .spyOn(document, 'getSelection')
      .mockReturnValue({ rangeCount: 2, isCollapsed: false } as Selection);
    const setData = jest.fn();

    expect(
      copyEnrichedTextSelection(container, {
        setData,
      } as unknown as DataTransfer)
    ).toBe(false);
    expect(setData).not.toHaveBeenCalled();
    getSelection.mockRestore();
  });
});
