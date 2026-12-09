import { Extension } from '@tiptap/core';
import type { MarkType, Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import type { OnLinkDetected } from '../../../types';
import {
  emitLinkDetected,
  type LinkEmitterState,
} from '../../tiptapWatchers/emitLinkDetected';
import { tiptapPosToNativePos } from '../../nativeMappers/positionMapping';
import { fullyMatchesLinkRegex } from './autolinkRegex';

interface DirtyBlock {
  node: Node;
  pos: number;
}

interface AutolinkPluginOptions {
  getLinkEmitter: () => LinkEmitterState;
}

const WHITESPACE_RE = /\S+/g;
// Stands in for images and other non-text nodes in a block's text.
const NON_TEXT_PLACEHOLDER = '\uFFFC';

function removeAutoLinksInRange(
  doc: Node,
  tr: Transaction,
  linkType: MarkType,
  from: number,
  to: number
): void {
  if (from >= to) return;

  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;

    const link = linkType.isInSet(node.marks);
    if (link?.attrs.auto === true) {
      tr.removeMark(
        Math.max(from, pos),
        Math.min(to, pos + node.nodeSize),
        linkType
      );
    }

    return false;
  });
}

function rangeHasManualLink(
  doc: Node,
  linkType: MarkType,
  from: number,
  to: number
): boolean {
  let found = false;

  doc.nodesBetween(from, to, (node) => {
    if (found) return false;
    if (!node.isText) return true;

    const link = linkType.isInSet(node.marks);
    if (link && link.attrs.auto !== true) found = true;

    return false;
  });

  return found;
}

function rangeHasExactAutoLink(
  doc: Node,
  linkType: MarkType,
  from: number,
  to: number,
  href: string
): boolean {
  let hasExact = true;
  let hasText = false;

  doc.nodesBetween(from, to, (node) => {
    if (!hasExact) return false;
    if (!node.isText) return true;

    hasText = true;
    const link = linkType.isInSet(node.marks);
    if (!link || link.attrs.auto !== true || link.attrs.href !== href) {
      hasExact = false;
    }
    return false;
  });

  return hasText && hasExact;
}

// The block's text, with one character per document position, so an index
// in it maps to `blockStart + index`.
function blockText(block: Node): string {
  let text = '';
  block.forEach((child) => {
    text += child.isText
      ? child.text!
      : NON_TEXT_PLACEHOLDER.repeat(child.nodeSize);
  });
  return text;
}

function getDirtyBlocks(
  doc: Node,
  transactions: readonly Transaction[]
): DirtyBlock[] {
  const mapping = new Mapping();
  for (const tr of transactions) mapping.appendMapping(tr.mapping);

  const blocks = new Map<number, Node>();
  const docSize = doc.content.size;

  mapping.maps.forEach((stepMap, i) => {
    const rest = mapping.slice(i + 1);

    stepMap.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const from = Math.max(0, rest.map(newStart, -1) - 1);
      const to = Math.min(docSize, rest.map(newEnd, 1) + 1);

      doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === 'codeBlock') return false;

        if (node.inlineContent && !blocks.has(pos)) {
          blocks.set(pos, node);
          return false;
        }

        return true;
      });
    });
  });

  return Array.from(blocks, ([pos, node]) => ({ pos, node }));
}

export const AutolinkPlugin = Extension.create<AutolinkPluginOptions>({
  name: 'autolinkDetector',
  addOptions() {
    return {
      getLinkEmitter: () => {
        throw new Error(
          'AutolinkPlugin.configure({ getLinkEmitter }) is required'
        );
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('autolinkDetector'),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;

          const state = this.options.getLinkEmitter();
          if (!state || state.linkRegex === null) return null;
          const { schema, doc, tr } = newState;
          const linkType = schema.marks.link;
          if (!linkType) return null;
          const blockingMarks = [
            schema.marks.code,
            schema.marks.mention,
          ].filter((mark): mark is MarkType => mark !== undefined);

          const dirtyBlocks = getDirtyBlocks(doc, transactions);
          if (dirtyBlocks.length === 0) return null;

          const detected: OnLinkDetected[] = [];

          for (const { node, pos } of dirtyBlocks) {
            const blockFrom = pos + 1;
            const blockTo = pos + node.nodeSize - 1;

            // find all valid links that should exist in this block
            const desiredLinks: Array<{
              start: number;
              end: number;
              href: string;
            }> = [];

            for (const match of blockText(node).matchAll(WHITESPACE_RE)) {
              const word = match[0];
              if (word.includes(NON_TEXT_PLACEHOLDER)) continue;
              const wordStart = blockFrom + match.index!;
              const wordEnd = wordStart + word.length;

              if (!fullyMatchesLinkRegex(word, state.linkRegex)) continue;
              // words with inline code or a mention in them are never linked
              if (
                blockingMarks.some((mark) =>
                  doc.rangeHasMark(wordStart, wordEnd, mark)
                )
              )
                continue;
              if (rangeHasManualLink(doc, linkType, wordStart, wordEnd))
                continue;

              desiredLinks.push({
                start: wordStart,
                end: wordEnd,
                href: word,
              });
            }

            let lastPos = blockFrom;

            for (const link of desiredLinks) {
              // strip auto links in the "gap" before this desired link
              removeAutoLinksInRange(doc, tr, linkType, lastPos, link.start);

              tr.addMark(
                link.start,
                link.end,
                linkType.create({ href: link.href, auto: true })
              );

              const alreadyExisted = rangeHasExactAutoLink(
                doc,
                linkType,
                link.start,
                link.end,
                link.href
              );

              // don't emit if the link was not changed
              if (!alreadyExisted) {
                detected.push({
                  text: link.href,
                  url: link.href,
                  start: tiptapPosToNativePos(doc, link.start),
                  end: tiptapPosToNativePos(doc, link.end),
                });
              }

              lastPos = link.end;
            }

            // strip rest of the auto links that are now not desired
            removeAutoLinksInRange(doc, tr, linkType, lastPos, blockTo);
          }

          if (tr.steps.length === 0) return null;

          for (const event of detected) emitLinkDetected(state, event);
          return tr;
        },
      }),
    ];
  },
});
