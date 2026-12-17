export type MentionPiece = { start: number; end: number; intact: boolean };

const collapseSpaces = (text: string) => text.replace(/\s+/g, ' ');

// pasted HTML has its runs of spaces collapsed, which the text attribute keeps
const toPattern = (text: string) =>
  text
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .split(/\s+/)
    .join('\\s+');

// Equal mentions that touch are joined into one run. Splits the run's text back
// into the mentions; the first one can have lost its start and the last one its
// end (e.g. a pasted part). Text that isn't such a sequence is a single piece.
export function splitMentionRun(
  runText: string,
  mentionText: string
): MentionPiece[] {
  const whole = (intact: boolean) => [
    { start: 0, end: runText.length, intact },
  ];
  if (!mentionText) return whole(runText === mentionText);

  const pattern = new RegExp(toPattern(mentionText), 'y');
  const first = runText.search(new RegExp(pattern.source));
  if (first === -1) return whole(false);

  const pieces: MentionPiece[] = [];
  if (first > 0) pieces.push({ start: 0, end: first, intact: false });

  let end = first;
  for (;;) {
    pattern.lastIndex = end;
    const match = pattern.exec(runText);
    if (!match) break;
    pieces.push({ start: end, end: end + match[0].length, intact: true });
    end += match[0].length;
  }
  if (end < runText.length) {
    pieces.push({ start: end, end: runText.length, intact: false });
  }

  const mention = collapseSpaces(mentionText);
  const isSequence =
    mention.endsWith(collapseSpaces(runText.slice(0, first))) &&
    mention.startsWith(collapseSpaces(runText.slice(end)));
  return isSequence ? pieces : whole(false);
}
