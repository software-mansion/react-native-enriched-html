// HTML parsing collapses runs of spaces, which the text attribute keeps
const collapseSpaces = (text: string) => text.replace(/\s+/g, ' ');

// Equal mentions that touch are joined into one run, so a run is intact when
// it's the mention's text once or several times in a row
export function isMentionIntact(runText: string, mentionText: string): boolean {
  const text = collapseSpaces(runText);
  const expected = collapseSpaces(mentionText);
  if (!expected) return text === expected;

  return text.length > 0 && text.split(expected).every((rest) => rest === '');
}
