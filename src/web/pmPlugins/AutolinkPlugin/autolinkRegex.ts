import defaultLinkRegex from '../../../utils/defaultLinkRegex.json';

// Shared with iOS and Android, which get generated copies of it
// (`yarn generate:link-regex`).
const DEFAULT_LINK_REGEX = new RegExp(
  defaultLinkRegex.pattern,
  defaultLinkRegex.caseInsensitive ? 'i' : ''
);

// Anchored copies of the link regexes, so a match has to cover the whole text.
const anchoredRegexes = new WeakMap<RegExp, RegExp>();

function anchored(re: RegExp): RegExp {
  let result = anchoredRegexes.get(re);
  if (!result) {
    // `g`/`y` would make `test` stateful and `m` would let `$` stop at a line
    // break, so drop them.
    result = new RegExp(`^(?:${re.source})$`, re.flags.replace(/[gmy]/g, ''));
    anchoredRegexes.set(re, result);
  }
  return result;
}

// Whether the regex can match the whole text. Automatic links are always whole
// words that fully match the link regex, on every platform.
export function fullyMatchesLinkRegex(
  text: string,
  linkRegex: RegExp | undefined
): boolean {
  if (!text) return false;
  return anchored(linkRegex ?? DEFAULT_LINK_REGEX).test(text);
}
