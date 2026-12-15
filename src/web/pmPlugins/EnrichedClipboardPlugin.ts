import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DOMSerializer, type Fragment } from '@tiptap/pm/model';
import { markClipboardContent } from '../utils/enrichedClipboard';

class MarkedClipboardSerializer extends DOMSerializer {
  override serializeFragment(
    fragment: Fragment,
    options?: { document?: Document },
    target?: HTMLElement | DocumentFragment
  ): DocumentFragment | HTMLElement {
    const dom = super.serializeFragment(fragment, options, target);
    // Nested content is serialized into a target; only mark the top level.
    if (!target) markClipboardContent(dom);
    return dom;
  }
}

/**
 * Marks HTML copied from the editor as ours, so it keeps its formatting when
 * pasted into an input with the normalizer off.
 */
export const EnrichedClipboardPlugin = Extension.create({
  name: 'enrichedClipboard',

  addProseMirrorPlugins() {
    const { nodes, marks } = DOMSerializer.fromSchema(this.editor.schema);
    const clipboardSerializer = new MarkedClipboardSerializer(nodes, marks);

    return [
      new Plugin({
        key: new PluginKey('enrichedClipboard'),
        props: { clipboardSerializer },
      }),
    ];
  },
});
