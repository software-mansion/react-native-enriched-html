export type MentionPiece = { start: number; end: number; intact: boolean };

const collapseSpaces = (text: string) => text.replace(/\s+/g, ' ');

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
  const first = mentionText ? runText.indexOf(mentionText) : -1;
  // pasted HTML has its runs of spaces collapsed, which the text attribute keeps
  if (first === -1) {
    return whole(collapseSpaces(runText) === collapseSpaces(mentionText));
  }

  const pieces: MentionPiece[] = [];
  if (first > 0) pieces.push({ start: 0, end: first, intact: false });

  let end = first;
  while (runText.startsWith(mentionText, end)) {
    pieces.push({ start: end, end: end + mentionText.length, intact: true });
    end += mentionText.length;
  }
  if (end < runText.length) {
    pieces.push({ start: end, end: runText.length, intact: false });
  }

  const isSequence =
    mentionText.endsWith(runText.slice(0, first)) &&
    mentionText.startsWith(runText.slice(end));
  return isSequence ? pieces : whole(false);
}
