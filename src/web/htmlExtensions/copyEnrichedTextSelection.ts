import { markClipboardContent } from '../utils/enrichedClipboard';

/**
 * Copies the selection inside an EnrichedText as HTML marked as ours, so it
 * keeps its formatting when pasted into an input with the normalizer off.
 * Returns false, leaving the browser's default copy, when the selection reaches outside the component.
 */
export function copyEnrichedTextSelection(
  container: HTMLElement,
  clipboardData: DataTransfer | null
): boolean {
  const selection = container.ownerDocument.getSelection();
  if (!clipboardData || !selection || selection.rangeCount !== 1) return false;
  if (selection.isCollapsed) return false;

  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return false;

  // cloneContents() leaves out the elements the whole selection sits in, e.g.
  // the <p> and <b> around a single selected word; add them back.
  let content: Node = range.cloneContents();
  for (
    let node: Node | null = range.commonAncestorContainer;
    node && node !== container;
    node = node.parentNode
  ) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const parent = node.cloneNode(false);
    parent.appendChild(content);
    content = parent;
  }

  const wrapper = container.ownerDocument.createElement('div');
  wrapper.appendChild(content);
  markClipboardContent(wrapper);

  clipboardData.setData('text/html', wrapper.innerHTML);
  clipboardData.setData('text/plain', selection.toString());
  return true;
}
