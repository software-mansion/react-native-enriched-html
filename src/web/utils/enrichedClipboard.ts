/**
 * Marks the HTML our components put on the clipboard, so a paste can tell it
 * apart from external HTML.
 */
export const ENRICHED_CLIPBOARD_ATTRIBUTE = 'data-enriched-clipboard';

// The attribute inside a tag. Text that only mentions it is escaped in HTML, so
// it can't match.
const MARKER_REGEX = new RegExp(
  `<[a-z][^>]*\\s${ENRICHED_CLIPBOARD_ATTRIBUTE}(?=[\\s=/>])`,
  'i'
);

export function hasEnrichedClipboardMarker(html: string): boolean {
  return MARKER_REGEX.test(html);
}

/** Marks the top-level elements of HTML about to be copied. */
export function markClipboardContent(
  content: DocumentFragment | HTMLElement
): void {
  for (const element of Array.from(content.children)) {
    element.setAttribute(ENRICHED_CLIPBOARD_ATTRIBUTE, '');
  }
}
