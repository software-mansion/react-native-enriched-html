import type {
  EnrichedTextHtmlStyle,
  HtmlStyle,
  MentionStyleProperties,
} from 'react-native-enriched-html';

export function withTranslucentBackgrounds<
  T extends HtmlStyle | EnrichedTextHtmlStyle,
>(style: T): T {
  const mention = style.mention as Record<string, MentionStyleProperties>;

  return {
    ...style,
    code: { ...style.code, backgroundColor: 'rgba(255, 255, 0, 0.5)' },
    mention: {
      '#': { ...mention['#'], backgroundColor: 'rgba(173, 216, 230, 0.5)' },
      '@': { ...mention['@'], backgroundColor: 'rgba(144, 238, 144, 0.5)' },
    },
  };
}
