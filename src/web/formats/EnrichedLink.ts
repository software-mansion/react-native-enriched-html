import Link, { type LinkOptions } from '@tiptap/extension-link';
import { mergeAttributes, type CommandProps } from '@tiptap/core';
import type { Editor } from '@tiptap/react';

import {
  nativeLeafText,
  nativePosToTiptapPos,
} from '../nativeMappers/positionMapping';
import { isLinkBlocked } from './formatRules';
import { fullyMatchesLinkRegex } from '../pmPlugins/AutolinkPlugin/autolinkRegex';

// Inline wrappers whose content counts as part of the link's word.
const INLINE_TAGS = new Set([
  'A',
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'SPAN',
  'CODE',
]);

// Elements that end a paragraph or line.
const BOUNDARY_TAGS = new Set([
  'BR',
  'P',
  'DIV',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'PRE',
  'CODEBLOCK',
]);

type Side = 'before' | 'after';

// The neighbour of `node` on the given side of the link.
const step = (node: Node, side: Side) =>
  side === 'before' ? node.previousSibling : node.nextSibling;

// Whether the edge of `node` facing the link touches it: true or false once
// decided, null when `node` is empty.
function edgeTouches(node: Node, side: Side): boolean | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    if (!text) return null;
    return !/\s/.test(side === 'before' ? text.slice(-1) : text[0]!);
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  if (BOUNDARY_TAGS.has(node.nodeName)) return false;
  if (!INLINE_TAGS.has(node.nodeName)) return true;

  let child = side === 'before' ? node.lastChild : node.firstChild;
  for (; child; child = step(child, side)) {
    const touches = edgeTouches(child, side);
    if (touches !== null) return touches;
  }
  return null;
}

// Whether the link touches something other than whitespace, a line break or
// the paragraph edge on the given side. Images, mentions and unknown elements
// count as touching.
function touchesContent(el: Element, side: Side): boolean {
  let node: Node = el;
  while (true) {
    for (let sib = step(node, side); sib; sib = step(sib, side)) {
      const touches = edgeTouches(sib, side);
      if (touches !== null) return touches;
    }
    const parent = node.parentElement;
    if (!parent || !INLINE_TAGS.has(parent.nodeName)) return false;
    node = parent;
  }
}

export const EnrichedLink = Link.extend<
  LinkOptions & { getLinkRegex: () => RegExp | null | undefined }
>({
  excludes: 'link code',

  parseHTML() {
    return [
      {
        tag: 'a[href]',
        getAttrs: (node: string | HTMLElement) => {
          if (typeof node === 'string') return null;
          const href = node.getAttribute('href');
          if (!href || /^javascript:/i.test(href)) return false;
          return null;
        },
      },
    ];
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      auto: {
        default: false,
        // HTML doesn't say whether a link was manual or automatic, so we guess
        // strictly (in sync with iOS and Android): only a whole-word link whose
        // text equals its fully matching href is automatic.
        parseHTML: (el) => {
          const href = el.getAttribute('href');
          const textContent = el.textContent;
          if (!href || href !== textContent) return false;

          const linkRegex = this.options.getLinkRegex();
          if (linkRegex === null) return false;

          return (
            fullyMatchesLinkRegex(href, linkRegex) &&
            !touchesContent(el, 'before') &&
            !touchesContent(el, 'after')
          );
        },
        renderHTML: () => {
          return {};
        },
      },
    };
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'a',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes),
      0,
    ];
  },

  addOptions() {
    const parent = this.parent?.()!;
    return {
      ...parent,
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      HTMLAttributes: {
        ...parent.HTMLAttributes,
        target: null,
        rel: null,
      },
      getLinkRegex: () => {
        throw new Error('EnrichedLink.configure({ getLinkRegex }) is required');
      },
    };
  },

  addKeyboardShortcuts() {
    return {};
  },

  addCommands() {
    const parent = this.parent?.();
    return {
      ...parent,
      setLink: (attributes) => (props: CommandProps) => {
        if (isLinkBlocked(props.editor)) {
          return false;
        }
        return parent?.setLink?.(attributes)(props) ?? false;
      },
      toggleLink: (attributes) => (props: CommandProps) => {
        if (isLinkBlocked(props.editor)) {
          return false;
        }
        return parent?.toggleLink?.(attributes)(props) ?? false;
      },
      unsetLink: () => (props: CommandProps) => {
        if (isLinkBlocked(props.editor)) {
          return false;
        }
        return parent?.unsetLink?.()(props) ?? false;
      },
    };
  },

  addPasteRules() {
    return [];
  },
});

export function removeLink(editor: Editor, start: number, end: number) {
  const { doc, selection: selectionBefore } = editor.state;
  const from = nativePosToTiptapPos(doc, start);
  const to = nativePosToTiptapPos(doc, end);
  editor
    .chain()
    .focus()
    .setTextSelection({ from, to })
    .unsetLink()
    .command(({ tr }) => {
      const mapped = selectionBefore.map(tr.doc, tr.mapping);
      if (mapped) {
        tr.setSelection(mapped);
      }
      return true;
    })
    .run();
}

export function setLink(
  editor: Editor,
  start: number,
  end: number,
  text: string,
  url: string
) {
  const { state } = editor;
  const doc = state.doc;
  const from = nativePosToTiptapPos(doc, start);
  const to = nativePosToTiptapPos(doc, end);

  if (isRangeLinkBlocked(editor, from, to)) {
    return;
  }

  if (text.length === 0 && from !== to) {
    editor.chain().focus().deleteRange({ from, to }).run();
  }

  if (text.length === 0 || url.length === 0) {
    return;
  }

  const linkType = state.schema.marks.link;
  if (!linkType) return;
  const linkMark = linkType.create({ href: url });
  editor
    .chain()
    .focus()
    .command(({ tr, state: s }) => {
      if (from === to) {
        const marksAtRangeStart = doc.resolve(from).marks();
        const marksWithLink = linkMark.addToSet(marksAtRangeStart);
        tr.insert(from, s.schema.text(text, marksWithLink));
      } else {
        const currentText = nativeLeafText(doc, from, to);

        if (text !== currentText) {
          const marksAtRangeStart = doc.resolve(from).marks();
          const marksWithLink = linkMark.addToSet(marksAtRangeStart);
          tr.replaceWith(from, to, s.schema.text(text, marksWithLink));
        } else {
          tr.addMark(from, to, linkMark);
        }
      }
      return true;
    })
    .run();
}

// We use this function instead of relying on editor.isActive('...') because it
// checks the current selection, not from and to passed by user
function isRangeLinkBlocked(editor: Editor, from: number, to: number): boolean {
  const { doc, schema } = editor.state;

  const hasInlineCode =
    schema.marks.code && doc.rangeHasMark(from, to, schema.marks.code);

  if (hasInlineCode) {
    return true;
  }

  let hasBlockedNode = false;
  const blockedNodes = ['codeBlock', 'image'];
  doc.nodesBetween(from, to, (node) => {
    if (hasBlockedNode) return false;
    if (blockedNodes.includes(node.type.name)) {
      hasBlockedNode = true;
      return false;
    }
    return true;
  });

  return hasBlockedNode;
}
