import type { HtmlStyle } from 'react-native-enriched-html';

function mergeHtmlStyle(
  base: HtmlStyle,
  override: Partial<HtmlStyle>
): HtmlStyle {
  const isPlainObject = (val: unknown): val is Record<string, unknown> =>
    typeof val === 'object' && val !== null && !Array.isArray(val);

  const result = { ...base } as Record<string, unknown>;

  for (const [key, val] of Object.entries(override)) {
    const prev = result[key];
    result[key] =
      isPlainObject(prev) && isPlainObject(val) ? { ...prev, ...val } : val;
  }

  return result as HtmlStyle;
}

// Merges a JSON with a partial htmlStyle into the base one. Falls back to the
// base one when the JSON is empty or invalid.
export function overrideHtmlStyle(
  base: HtmlStyle,
  overrideJson: string
): HtmlStyle {
  const raw = overrideJson.trim();
  if (!raw) {
    return base;
  }
  try {
    return mergeHtmlStyle(base, JSON.parse(raw) as Partial<HtmlStyle>);
  } catch {
    return base;
  }
}
