import { Fragment } from '@tiptap/pm/model';
import type { Mark, Node } from '@tiptap/pm/model';
import { splitMentionRun } from './splitMentionRun';

const mentionMark = (node: Node): Mark | undefined =>
  node.marks.find((m) => m.type.name === 'mention');

// Drops the mention mark from pasted text that doesn't match the mention, or
// with removeContent the text as well
export function stripPartialMentionMarks(
  fragment: Fragment,
  removeContent = false
): Fragment {
  return removeContent
    ? removePartialMentions(fragment)
    : stripPartialMarks(fragment);
}

function stripPartialMarks(fragment: Fragment): Fragment {
  const nodes: Node[] = [];
  fragment.forEach((node) =>
    nodes.push(
      node.isText
        ? node.mark(
            node.marks.filter(
              (m) =>
                m.type.name !== 'mention' ||
                node.text === (m.attrs.text as string)
            )
          )
        : node.copy(stripPartialMarks(node.content))
    )
  );
  return Fragment.from(nodes);
}

// Formatting splits a mention into several text nodes, so the text is compared
// per run of nodes with the same mention
function removePartialMentions(fragment: Fragment): Fragment {
  const nodes: Node[] = [];
  let run: Node[] = [];

  const flushRun = () => {
    const mark = run[0] && mentionMark(run[0]);
    if (mark) {
      const text = run.map((node) => node.text).join('');
      splitMentionRun(text, mark.attrs.text as string)
        .filter(({ intact }) => intact)
        .forEach(({ start, end }) =>
          Fragment.fromArray(run)
            .cut(start, end)
            .forEach((node) => nodes.push(node))
        );
    }
    run = [];
  };

  fragment.forEach((node) => {
    const mark = node.isText ? mentionMark(node) : undefined;
    const runMark = run[0] && mentionMark(run[0]);
    if (runMark && !(mark && mark.eq(runMark))) flushRun();

    if (mark) run.push(node);
    else if (node.isText) nodes.push(node);
    else nodes.push(node.copy(removePartialMentions(node.content)));
  });
  flushRun();

  return Fragment.fromArray(nodes);
}
