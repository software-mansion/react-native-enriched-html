import defaultLinkRegex from '../../../utils/defaultLinkRegex.json';

// Shared with iOS and Android, which get generated copies of it
// (`yarn generate:link-regex`).
const DEFAULT_LINK_REGEX = new RegExp(
  defaultLinkRegex.pattern,
  defaultLinkRegex.caseInsensitive ? 'gi' : 'g'
);

function asGlobalRegex(re: RegExp): RegExp {
  return re.global
    ? re
    : new RegExp(re.source, `${re.flags.replace(/g/g, '')}g`);
}

// Whether one of the regex's matches covers the whole text. Automatic links
// are always whole words that fully match the link regex, on every platform.
export function fullyMatchesLinkRegex(
  text: string,
  linkRegex: RegExp | undefined
): boolean {
  const re = linkRegex ? asGlobalRegex(linkRegex) : DEFAULT_LINK_REGEX;
  for (const m of text.matchAll(re)) {
    if (m.index === 0 && m[0].length === text.length) return true;
  }
  return false;
}
