import type { EnrichedTextHtmlStyle, HtmlStyle } from '../../types';
import {
  DEFAULT_ENRICHED_TEXT_STYLE,
  DEFAULT_HTML_STYLE,
} from '../defaultHtmlStyle';
import {
  normalizeEnrichedTextHtmlStyle,
  normalizeHtmlStyle,
} from '../normalizeHtmlStyle';

// Keep colors as given, so the results can be compared with the defaults.
jest.mock('react-native', () => ({
  processColor: (color: unknown) => color,
}));

const DEFAULT_MENTION = DEFAULT_HTML_STYLE.mention as Record<string, unknown>;
const DEFAULT_ENRICHED_TEXT_MENTION =
  DEFAULT_ENRICHED_TEXT_STYLE.mention as Record<string, unknown>;

// The internal style types `mention` as an opaque codegen value.
const mentionsOf = (style: { mention?: unknown }) =>
  style.mention as Record<string, Record<string, unknown>>;

describe('normalizeHtmlStyle', () => {
  describe('undefined values fall back to the defaults', () => {
    it('in the flat form of mention', () => {
      const style = {
        mention: { borderRadius: undefined, color: undefined },
      } as HtmlStyle;

      const mention = mentionsOf(normalizeHtmlStyle(style, ['@', '#']));

      for (const indicator of ['@', '#']) {
        expect(mention[indicator]).toEqual(DEFAULT_MENTION);
      }
    });

    it('in the per-indicator record form of mention', () => {
      const style = {
        mention: {
          '@': { borderRadius: undefined, color: 'red' },
          '#': { color: undefined, borderRadius: 6 },
        },
      } as HtmlStyle;

      const mention = mentionsOf(normalizeHtmlStyle(style, ['@', '#']));

      expect(mention['@']).toEqual({ ...DEFAULT_MENTION, color: 'red' });
      expect(mention['#']).toEqual({ ...DEFAULT_MENTION, borderRadius: 6 });
    });

    it('in the default entry of the record form of mention', () => {
      const style = {
        mention: { default: { borderRadius: undefined, color: undefined } },
      } as HtmlStyle;

      const mention = mentionsOf(normalizeHtmlStyle(style, ['@']));

      expect(mention['@']).toEqual(DEFAULT_MENTION);
    });

    it('in the other tags', () => {
      const style = {
        codeblock: { borderRadius: undefined, color: undefined },
        h1: { fontSize: undefined },
      } as HtmlStyle;

      const { codeblock, h1 } = normalizeHtmlStyle(style, []);

      expect(codeblock).toEqual(DEFAULT_HTML_STYLE.codeblock);
      expect(h1).toEqual(DEFAULT_HTML_STYLE.h1);
    });
  });

  it('keeps defined values', () => {
    const style: HtmlStyle = {
      mention: { borderRadius: 6, color: 'red' },
      codeblock: { borderRadius: 4 },
    };

    const normalized = normalizeHtmlStyle(style, ['@']);
    const mention = mentionsOf(normalized);
    const { codeblock } = normalized;

    expect(mention['@']).toEqual({
      ...DEFAULT_MENTION,
      borderRadius: 6,
      color: 'red',
    });
    expect(codeblock).toEqual({
      ...DEFAULT_HTML_STYLE.codeblock,
      borderRadius: 4,
    });
  });
});

describe('normalizeEnrichedTextHtmlStyle', () => {
  it('falls back to the defaults for undefined values in the flat form of mention', () => {
    const style = {
      mention: { borderRadius: undefined, color: undefined },
    } as EnrichedTextHtmlStyle;

    const mention = mentionsOf(normalizeEnrichedTextHtmlStyle(style));

    expect(mention._default).toEqual(DEFAULT_ENRICHED_TEXT_MENTION);
  });

  it('falls back to the defaults for undefined values in the record form of mention', () => {
    const style = {
      mention: {
        '@': { borderRadius: undefined, color: 'red' },
        '#': { color: undefined },
      },
    } as EnrichedTextHtmlStyle;

    const mention = mentionsOf(normalizeEnrichedTextHtmlStyle(style));

    expect(mention['@']).toEqual({
      ...DEFAULT_ENRICHED_TEXT_MENTION,
      color: 'red',
    });
    expect(mention['#']).toEqual(DEFAULT_ENRICHED_TEXT_MENTION);
  });
});
