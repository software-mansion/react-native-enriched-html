import * as htmlNormalizer from '../normalization/htmlNormalizer';
import {
  isInternalHtml,
  plainTextToHtml,
  prepareIncomingHtml,
} from '../normalization/incomingHtml';
import { preparePastedHtmlForTiptap } from '../normalization/tiptapHtmlNormalizer';
import { prepareHtmlForWeb } from '../normalization/prepareHtmlForWeb';

let normalizeSpy: jest.SpyInstance;

beforeEach(() => {
  normalizeSpy = jest.spyOn(htmlNormalizer, 'normalizeHtml');
});

afterEach(() => {
  normalizeSpy.mockRestore();
});

test.each([
  ['<html><p>a</p></html>', true],
  ['\n<html><p>a</p></html>\n', true],
  ['<html lang="en"><p>a</p></html>', false],
  ['<p>a</p>', false],
])('isInternalHtml(%j) is %s', (html, expected) => {
  expect(isInternalHtml(html)).toBe(expected);
});

test.each([
  ['', ''],
  ['a\nb', '<p>a</p><p>b</p>'],
  ['a\r\n\r\nb', '<p>a</p><br><p>b</p>'],
  ['  <b>x</b> & y', '<p>  &lt;b&gt;x&lt;/b&gt; &amp; y</p>'],
])('plainTextToHtml(%j) is %j', (text, expected) => {
  expect(plainTextToHtml(text)).toBe(expected);
});

describe('prepareIncomingHtml', () => {
  test.each([true, false])(
    'uses the editor HTML as is (useHtmlNormalizer=%s)',
    (useHtmlNormalizer) => {
      expect(
        prepareIncomingHtml('<html><p><b>a</b></p></html>', useHtmlNormalizer)
      ).toBe('<p><b>a</b></p>');
      expect(normalizeSpy).not.toHaveBeenCalled();
    }
  );

  test('normalizes other HTML with the normalizer on', () => {
    expect(prepareIncomingHtml('<strong>a</strong>', true)).toBe('<b>a</b>');
  });

  test('shows other HTML as plain text with the normalizer off', () => {
    expect(prepareIncomingHtml('<b>a</b>', false)).toBe(
      '<p>&lt;b&gt;a&lt;/b&gt;</p>'
    );
  });
});

describe('preparePastedHtmlForTiptap', () => {
  test('normalizes <html>-wrapped clipboard HTML', () => {
    preparePastedHtmlForTiptap(
      '<html><body><strong>a</strong></body></html>',
      true
    );
    expect(normalizeSpy).toHaveBeenCalledTimes(1);
  });

  test('keeps clipboard HTML as HTML with the normalizer off', () => {
    expect(preparePastedHtmlForTiptap('<b>a</b>', false)).toBe('<b>a</b>');
  });
});

describe('prepareHtmlForWeb', () => {
  test('drops layout whitespace of pretty-printed editor HTML', () => {
    const html =
      '<html>\n<p>a <b>b</b></p>\n<br>\n<ul>\n<li>x</li>\n</ul>\n' +
      '<blockquote>\n<p>q</p>\n</blockquote>\n</html>';
    expect(prepareHtmlForWeb(html, true)).toBe(
      '<p>a <b>b</b></p><br><ul><li><p>x</p></li></ul>' +
        '<blockquote><p>q</p></blockquote>'
    );
  });

  test('keeps &nbsp; between tags of editor HTML', () => {
    expect(
      prepareHtmlForWeb(
        '<html><blockquote><b>A</b>&nbsp;<i>B</i></blockquote></html>',
        true
      )
    ).toBe('<blockquote><b>A</b>&nbsp;<i>B</i></blockquote>');
  });

  test('keeps whitespace in normalized HTML', () => {
    expect(prepareHtmlForWeb('<b>a</b> <i>b</i>', true)).toBe(
      '<b>a</b> <i>b</i>'
    );
  });
});
