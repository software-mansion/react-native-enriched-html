import type { SanitizationConfig } from '../../types';
import { sanitizeHtml } from '../sanitization/htmlSanitizer';
import { normalizeHtml } from './htmlNormalizer';

/**
 * The editor's own HTML is wrapped in <html>...</html>; surrounding whitespace
 * is ignored.
 */
export function isInternalHtml(html: string): boolean {
  const trimmed = html.trim();
  return trimmed.startsWith('<html>') && trimmed.endsWith('</html>');
}

/**
 * Turns a value (defaultValue, setValue, children) into canonical HTML:
 * - the editor's own HTML is used as is,
 * - other HTML is normalized when the normalizer is on,
 * - otherwise the value is shown as plain text.
 */
export function prepareIncomingHtml(
  html: string,
  useHtmlNormalizer: boolean | undefined,
  sanitizationConfig?: SanitizationConfig
): string {
  // Checked before sanitization, which drops the <html> wrapper.
  if (isInternalHtml(html)) return sanitizeHtml(html, sanitizationConfig);
  if (!useHtmlNormalizer) return plainTextToHtml(html);
  return normalizeHtml(sanitizeHtml(html, sanitizationConfig));
}

/** A paragraph per line, an empty line as <br>, and any tags as literal text. */
export function plainTextToHtml(text: string): string {
  if (text === '') return '';
  return text
    .split(/\r\n?|\n/)
    .map((line) => (line === '' ? '<br>' : `<p>${escapeHtml(line)}</p>`))
    .join('');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
