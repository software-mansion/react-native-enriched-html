import { sanitizeHtml } from '../sanitization/htmlSanitizer';
import type { SanitizationConfig } from '../../types';
import {
  checkboxHtmlForTiptap,
  checkboxHtmlFromTiptap,
} from './checkboxHtmlNormalizer';
import { normalizeColorToHex } from './colorNormalizer';
import { normalizeHtml } from './htmlNormalizer';
import { prepareIncomingHtml } from './incomingHtml';

export function prepareHtmlForTiptap(
  html: string,
  useHtmlNormalizer: boolean | undefined,
  sanitizationConfig?: SanitizationConfig
): string {
  return toTiptapFormat(
    prepareIncomingHtml(html, useHtmlNormalizer, sanitizationConfig)
  );
}

/**
 * Clipboard HTML is treated as external even when <html>-wrapped (Windows Chromium provides such format),
 * so with the normalizer on, the editor's own copied HTML gets a harmless extra normalizer pass too.
 * The plain-text fallback with the normalizer off is done in `handlePaste`.
 */
export function preparePastedHtmlForTiptap(
  html: string,
  useHtmlNormalizer: boolean | undefined,
  sanitizationConfig?: SanitizationConfig
): string {
  html = sanitizeHtml(html, sanitizationConfig);
  return toTiptapFormat(useHtmlNormalizer ? normalizeHtml(html) : html);
}

function toTiptapFormat(html: string): string {
  html = checkboxHtmlForTiptap(html);
  return html.replace(/<br\s*\/?>/gi, '<p></p>');
}

export function normalizeHtmlFromTiptap(
  html: string,
  getSanitizationConfig: () => SanitizationConfig | undefined
): string {
  const sanitizationConfig = getSanitizationConfig();
  html = sanitizeHtml(html, sanitizationConfig);
  html = checkboxHtmlFromTiptap(html);

  // Strip <p> wrappers inside <li> elements.
  // TipTap renders <li><p>text</p></li> but native expects <li>text</li>.
  // This regex is safe because EnrichedListItem.content is 'paragraph', which
  // prevents TipTap from ever emitting nested lists
  html = html.replace(
    /<li([^>]*)>\s*<p[^>]*>(.*?)<\/p>\s*<\/li>/gs,
    '<li$1>$2</li>'
  );

  // Convert remaining empty <p></p> to <br> (outside of lists)
  html = html.replace(/<p><\/p>/g, '<br>');

  // Convert <img> tags to self-closing tags
  html = html.replace(/<img\b([^>]*)>/gi, (_, attrs: string) => {
    if (attrs.trimEnd().endsWith('/')) {
      return `<img${attrs}>`;
    }
    return `<img${attrs}/>`;
  });

  // Find all style="..." attributes in the HTML
  html = html.replace(/style="([^"]*)"/gi, (_, styleString: string) => {
    let updatedStyle = styleString;

    // Convert color: <value> to hex
    updatedStyle = updatedStyle.replace(
      /(?:^|;)\s*color\s*:\s*([^;]+)/gi,
      (match, colorValue) => {
        const hex = normalizeColorToHex(colorValue);
        return hex ? match.replace(colorValue, hex) : match;
      }
    );

    // Convert background-color: <value> to hex
    updatedStyle = updatedStyle.replace(
      /(?:^|;)\s*background-color\s*:\s*([^;]+)/gi,
      (match, bgColorValue) => {
        const hex = normalizeColorToHex(bgColorValue);
        return hex ? match.replace(bgColorValue, hex) : match;
      }
    );

    return `style="${updatedStyle}"`;
  });

  return `<html>${html}</html>`;
}
