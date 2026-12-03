import type { EditorView } from '@tiptap/pm/view';
import { isInternalHtml } from '../normalization/incomingHtml';

/**
 * With the normalizer off, pastes HTML that isn't the editor's own as plain text
 * (or nothing, if there is none). Our own HTML is recognised by the same <html>
 * wrapper check, or `data-pm-slice`, because HTML copied from a TipTap editor has no
 * <html> wrapper.
 */
export function handlePasteExternalHtmlAsText(
  view: EditorView,
  event: ClipboardEvent,
  useHtmlNormalizer: boolean | undefined
): boolean {
  const html = event.clipboardData?.getData('text/html');
  if (
    useHtmlNormalizer ||
    !html ||
    isInternalHtml(html) ||
    html.includes('data-pm-slice')
  ) {
    return false;
  }

  const text = event.clipboardData?.getData('text/plain');
  // No event is passed on, so this handler doesn't run again for this paste.
  if (text) view.pasteText(text);
  return true;
}
