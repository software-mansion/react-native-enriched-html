import type { EditorView } from '@tiptap/pm/view';
import { hasEnrichedClipboardMarker } from './enrichedClipboard';

/**
 * With the normalizer off, pastes HTML that isn't from our components as plain
 * text (or nothing, if there is none). Our copies are recognised by their
 * clipboard marker (there are cases where we don't apply <html> wrapper and where
 * some external sources can provide it leading to wrong recognition).
 */
export function handlePasteExternalHtmlAsText(
  view: EditorView,
  event: ClipboardEvent,
  useHtmlNormalizer: boolean | undefined
): boolean {
  const html = event.clipboardData?.getData('text/html');
  if (useHtmlNormalizer || !html || hasEnrichedClipboardMarker(html)) {
    return false;
  }

  const text = event.clipboardData?.getData('text/plain');
  // No event is passed on, so this handler doesn't run again for this paste.
  if (text) view.pasteText(text);
  return true;
}
