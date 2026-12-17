import { isHistoryTransaction } from '@tiptap/pm/history';
import type { Mark, MarkType, Node } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import {
  collectMentionMarkRanges,
  type MentionMarkRange,
} from './removeMentionMarksIfSpansResized';
import { splitMentionRun } from './splitMentionRun';

type Range = { from: number; to: number };

// With removeInvalidMentionContent, removes mentions whose text changed or
// doesn't match them, together with their text
export function removeChangedMentions(
  transactions: readonly Transaction[],
  oldState: EditorState,
  newState: EditorState
): Transaction | null {
  if (!transactions.some((tr) => tr.docChanged)) return null;
  // undo and redo bring back documents that were already checked
  if (transactions.some(isHistoryTransaction)) return null;

  const mentionType = newState.schema.marks.mention;
  if (!mentionType) return null;

  const tr = newState.tr;
  const toDelete: Range[] = [];

  for (const run of collectMentionRuns(oldState.doc, mentionType)) {
    for (const { from, to } of piecesOf(run, oldState.doc)) {
      const newRange = mapRange(transactions, from, to);
      if (
        newRange &&
        newState.doc.textBetween(newRange.from, newRange.to) !==
          oldState.doc.textBetween(from, to)
      ) {
        toDelete.push(newRange);
      }
    }
  }
  stripInheritedMarks(tr, transactions, oldState.doc, mentionType);
  deleteRanges(tr, toDelete);

  // mentions that came in with text that doesn't match them (setValue,
  // defaultValue, paste) have no old version to compare with
  const mismatched = collectMentionRuns(tr.doc, mentionType).flatMap((run) =>
    piecesOf(run, tr.doc).filter(({ intact }) => !intact)
  );
  deleteRanges(tr, mismatched);

  return tr.docChanged ? tr : null;
}

// Text typed between or over equal mentions inherits their mark. It reuses the
// mark's instance, while new content (setValue, paste) comes with its own.
function stripInheritedMarks(
  tr: Transaction,
  transactions: readonly Transaction[],
  oldDoc: Node,
  mentionType: MarkType
): void {
  const oldMarks = new Set(
    collectMentionMarkRanges(oldDoc, mentionType).map(({ mark }) => mark)
  );

  for (const inserted of insertedRanges(transactions)) {
    for (const { from, to, mark } of collectMentionMarkRanges(
      tr.doc,
      mentionType
    )) {
      const start = Math.max(from, inserted.from);
      const end = Math.min(to, inserted.to);
      if (start >= end || !oldMarks.has(mark)) continue;

      // moved mentions (drag and drop) are still whole
      const text = tr.doc.textBetween(start, end);
      const isWhole = splitMentionRun(text, mark.attrs.text as string).every(
        ({ intact }) => intact
      );
      if (!isWhole) tr.removeMark(start, end, mark);
    }
  }
}

function insertedRanges(transactions: readonly Transaction[]): Range[] {
  const maps = transactions.flatMap(({ mapping }) => mapping.maps);
  const ranges: Range[] = [];
  maps.forEach((map, i) =>
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const from = maps.slice(i + 1).reduce((p, m) => m.map(p, 1), newStart);
      const to = maps.slice(i + 1).reduce((p, m) => m.map(p, -1), newEnd);
      if (from < to) ranges.push({ from, to });
    })
  );
  return ranges;
}

function deleteRanges(tr: Transaction, ranges: Range[]): void {
  // from the end, so earlier positions stay valid
  [...ranges]
    .sort((a, b) => b.from - a.from)
    .forEach(({ from, to }) => tr.delete(from, to));
}

function piecesOf(run: MentionMarkRange, doc: Node) {
  const text = doc.textBetween(run.from, run.to);
  return splitMentionRun(text, run.mark.attrs.text as string).map(
    ({ start, end, intact }) => ({
      from: run.from + start,
      to: run.from + end,
      intact,
    })
  );
}

// The range after the transactions, or null when one step replaced all of it
function mapRange(
  transactions: readonly Transaction[],
  from: number,
  to: number
): Range | null {
  for (const { mapping } of transactions) {
    for (const map of mapping.maps) {
      let replaced = false;
      map.forEach((start, end) => {
        if (start <= from && end >= to) replaced = true;
      });
      if (replaced) return null;
      from = map.map(from, 1);
      to = map.map(to, -1);
    }
  }
  return { from, to };
}

// Formatting splits a mention into text nodes with equal, but not always
// identical, marks
function collectMentionRuns(
  doc: Node,
  mentionType: MarkType
): MentionMarkRange[] {
  const runs: { from: number; to: number; mark: Mark }[] = [];
  for (const range of collectMentionMarkRanges(doc, mentionType)) {
    const prev = runs[runs.length - 1];
    if (prev && prev.to === range.from && prev.mark.eq(range.mark)) {
      prev.to = range.to;
    } else {
      runs.push({ ...range });
    }
  }
  return runs;
}
