/*
 * Custom HTML normalizer for TipTap input.
 * Mirrors the native GumboNormalizer (cpp/parser/GumboNormalizer.c)
 */

type CssStyles = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
};

const INLINE_TAGS = new Set([
  'b',
  'i',
  'u',
  's',
  'code',
  'a',
  'strong',
  'em',
  'del',
  'strike',
  'ins',
  'mention',
]);

const BLOCK_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'codeblock',
  'pre',
]);

const SELF_CLOSING_TAGS = new Set(['br', 'img']);

const PASS_TAGS = new Set(['html', 'head', 'body']);

const STRIPPED_TAGS = new Set(['meta', 'style', 'script', 'title', 'link']);

const TABLE_TAGS = new Set([
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
  'colgroup',
  'col',
]);

// table tags that hold inline text rather than other table parts
const TABLE_TEXT_TAGS = new Set(['td', 'th', 'caption']);

function canonicalName(name: string): string {
  switch (name) {
    case 'strong':
      return 'b';
    case 'em':
      return 'i';
    case 'del':
    case 'strike':
      return 's';
    case 'ins':
      return 'u';
    case 'pre':
      return 'codeblock';
    default:
      return name;
  }
}

type TagClass = 'skip' | 'inline' | 'block' | 'self-closing' | 'pass';

function classifyTag(name: string): TagClass {
  if (INLINE_TAGS.has(name)) return 'inline';
  if (BLOCK_TAGS.has(name)) return 'block';
  if (SELF_CLOSING_TAGS.has(name)) return 'self-closing';
  if (PASS_TAGS.has(name)) return 'pass';
  return 'skip';
}

function isElement(node: Node | null): node is Element {
  return !!node && node.nodeType === Node.ELEMENT_NODE;
}

function isText(node: Node | null): boolean {
  return !!node && node.nodeType === Node.TEXT_NODE;
}

function tagName(node: Node | null): string | null {
  if (!isElement(node)) return null;
  return node.tagName.toLowerCase();
}

function isListNode(node: Node | null): boolean {
  const n = tagName(node);
  return n === 'ul' || n === 'ol';
}

function isBlockquoteNode(node: Node | null): boolean {
  return tagName(node) === 'blockquote';
}

function isBrNode(node: Node | null): boolean {
  return tagName(node) === 'br';
}

function isCodeBlockNode(node: Node | null): boolean {
  const name = tagName(node);
  return name === 'pre' || name === 'codeblock';
}

function isBlockProducing(node: Node | null): boolean {
  const n = tagName(node);
  if (!n) return false;
  if (classifyTag(n) === 'block') return true;
  return n === 'div' || n === 'table' || n === 'tr';
}

function isPurelyInline(node: Element): boolean {
  for (const child of Array.from(node.childNodes)) {
    if (isBlockProducing(child)) return false;
  }
  return true;
}

function hasBlockOrBqChild(node: Element): boolean {
  for (const child of Array.from(node.childNodes)) {
    if (isBlockProducing(child) || isBlockquoteNode(child)) return true;
  }
  return false;
}

function findCssValue(style: string, prop: string): string | null {
  // Returns the value of the last declaration with this property name.
  // Mirrors GumboNormalizer's find_css_value scanning behavior.
  const re = new RegExp(
    `(?:^|;)\\s*${prop.replace(/[-/\\^$*+?.()|[\\]{}]/g, '\\$&')}\\s*:\\s*([^;]*)`,
    'i'
  );

  const m = re.exec(style);
  if (m !== null) {
    return (m[1] ?? '').trim();
  }
  return null;
}

function findAllCssValues(style: string, prop: string): string[] {
  const re = new RegExp(
    `(?:^|;)\\s*${prop.replace(/[-/\\^$*+?.()|[\\]{}]/g, '\\$&')}\\s*:\\s*([^;]*)`,
    'gi'
  );
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(style)) !== null) {
    out.push((m[1] ?? '').trim());
  }
  return out;
}

function parseCssStyle(style: string | null): CssStyles {
  const result: CssStyles = {
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
  };
  if (!style) return result;

  const fw = findCssValue(style, 'font-weight');
  if (fw) {
    const lower = fw.toLowerCase();
    if (lower.includes('bold') || lower.includes('bolder')) {
      result.bold = true;
    } else {
      const num = parseInt(fw, 10);
      if (!Number.isNaN(num) && num >= 700) result.bold = true;
    }
  }

  const fs = findCssValue(style, 'font-style');
  if (fs) {
    const lower = fs.toLowerCase();
    if (lower.includes('italic') || lower.includes('oblique'))
      result.italic = true;
  }

  // text-decoration / text-decoration-line: scan ALL declarations
  const decorations = [
    ...findAllCssValues(style, 'text-decoration-line'),
    ...findAllCssValues(style, 'text-decoration'),
  ];
  for (const v of decorations) {
    const lower = v.toLowerCase();
    if (lower.includes('underline')) result.underline = true;
    if (lower.includes('line-through')) result.strikethrough = true;
  }

  return result;
}

type CustomStyle = {
  fg: string;
  bg: string;
  fontSize: string;
  fontFamily: string;
};

function ownCssValue(value: string): string {
  // `inherit` must not overwrite the parent span's value
  return value.toLowerCase() === 'inherit' ? '' : value;
}

function parseCustomStyle(el: Element): CustomStyle {
  const style = (el as HTMLElement).style;
  return {
    fg: ownCssValue(style.color),
    // we don't want `transparent` to overwrite it's parent span's background-color
    bg:
      style.backgroundColor.toLowerCase() === 'transparent'
        ? ''
        : ownCssValue(style.backgroundColor),
    fontSize: ownCssValue(style.fontSize),
    fontFamily: escapeText(ownCssValue(style.fontFamily)),
  };
}

function customStyleIsEmpty(s: CustomStyle): boolean {
  return !s.fg && !s.bg && !s.fontSize && !s.fontFamily;
}

function emitCustomStyleOpen(s: CustomStyle): string {
  const styleParts: string[] = [];
  if (s.fg) styleParts.push(`color: ${s.fg}`);
  if (s.bg) styleParts.push(`background-color: ${s.bg}`);
  if (s.fontSize) styleParts.push(`font-size: ${s.fontSize}`);
  if (s.fontFamily) styleParts.push(`font-family: ${s.fontFamily}`);
  return `<span style="${styleParts.join('; ')}">`;
}

function extraStyles(s: CssStyles, tag: string): CssStyles {
  return {
    bold: s.bold && tag !== 'b',
    italic: s.italic && tag !== 'i',
    underline: s.underline && tag !== 'u',
    strikethrough: s.strikethrough && tag !== 's',
  };
}

function emitStylesOpen(s: CssStyles): string {
  let out = '';
  if (s.bold) out += '<b>';
  if (s.italic) out += '<i>';
  if (s.underline) out += '<u>';
  if (s.strikethrough) out += '<s>';
  return out;
}

function emitStylesClose(s: CssStyles): string {
  let out = '';
  if (s.strikethrough) out += '</s>';
  if (s.underline) out += '</u>';
  if (s.italic) out += '</i>';
  if (s.bold) out += '</b>';
  return out;
}

// Tags that may carry a text-align style in our canonical output
const ALIGN_TAGS = new Set([
  'p',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);
const ALIGN_VALUES = new Set(['left', 'center', 'right', 'justify']);

function emitAlignment(el: Element, name: string): string {
  if (!ALIGN_TAGS.has(name)) return '';
  const align = findCssValue(el.getAttribute('style') ?? '', 'text-align');
  if (!align) return '';
  const lower = align.toLowerCase();
  if (!ALIGN_VALUES.has(lower)) return '';
  return ` style="text-align: ${lower}"`;
}

function emitOneAttr(el: Element, attr: string): string {
  const val = el.getAttribute(attr);
  if (val == null || val === '') return '';
  const escaped = escapeText(val);
  return ` ${attr}="${escaped}"`;
}

function emitAttributes(el: Element, name: string): string {
  switch (name) {
    case 'a':
      return emitOneAttr(el, 'href');
    case 'img':
      return (
        (el.getAttribute('src') ? emitOneAttr(el, 'src') : ' src=""') +
        emitOneAttr(el, 'alt') +
        emitOneAttr(el, 'width') +
        emitOneAttr(el, 'height')
      );
    case 'ul':
      return (
        (isCheckboxList(el) ? ' data-type="checkbox"' : '') +
        emitAlignment(el, name)
      );
    case 'li':
      // "" is U+F0FE (MS Word checked box); often encoded as "\xEF\x83\xBE" in UTF-8.
      const isChecked =
        el.hasAttribute('checked') ||
        el.getAttribute('data-checked') === 'true' ||
        el.getAttribute('aria-checked') === 'true' ||
        el.getAttribute('data-leveltext') === ''; // MS Word checked box
      return isChecked ? ' checked' : '';
    case 'mention':
      let out = '';
      for (const attr of Array.from(el.attributes)) {
        out += emitOneAttr(el, attr.name);
      }
      return out;
    default:
      // preserve text-align
      return emitAlignment(el, name);
  }
}

function isCheckboxList(el: Element): boolean {
  if (
    el.getAttribute('data-type') === 'checkbox' ||
    el.getAttribute('data-type') === 'checkboxList'
  ) {
    return true;
  }

  // In Google Docs and MS Word the <li> elements define if it is a checkbox
  // list. We only need to check the first <li>.
  const firstLi = Array.from(el.children).find(
    (c) => c.tagName.toLowerCase() === 'li'
  );
  if (firstLi) {
    const role = firstLi.getAttribute('role');
    const className = firstLi.getAttribute('class') || '';

    // Matches Google Docs (role="checkbox") OR MS Word (class includes "checklist")
    if (role === 'checkbox' || className.includes('checklist')) {
      return true;
    }
  }

  return false;
}

function isGoogleDocsWrapper(el: Element, tag: string): boolean {
  if (tag !== 'b') return false;
  const id = el.getAttribute('id');
  return !!id && id.startsWith('docs-internal-guid-') && id.length > 20;
}

// --- Nested custom style spans ---

function isStyledSpan(node: Node): boolean {
  return (
    tagName(node) === 'span' &&
    !customStyleIsEmpty(parseCustomStyle(node as Element))
  );
}

function hasStyledSpanDescendant(node: Element): boolean {
  for (const c of Array.from(node.childNodes)) {
    if (isStyledSpan(c) || (isElement(c) && hasStyledSpanDescendant(c))) {
      return true;
    }
  }
  return false;
}

function escapeText(s: string): string {
  return s.replace(/[&<>"']/g, (match) => {
    switch (match) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return match;
    }
  });
}

// --- Blockquote content flattening ---

function isWhitespaceOnly(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    // space, tab, LF, CR, FF
    if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x0c) {
      return false;
    }
  }
  return true;
}

/** Whitespace-only text next to blocks or between table parts is just layout.
 *  E.g. `<p>123</p>\n<p>456</p>`. */
function isLayoutWhitespace(node: Node): boolean {
  const parent = node.parentNode;
  if (!isWhitespaceOnly(node.textContent ?? '') || !isElement(parent)) {
    return false;
  }
  const parentName = parent.tagName.toLowerCase();
  return (
    hasBlockOrBqChild(parent) ||
    (TABLE_TAGS.has(parentName) && !TABLE_TEXT_TAGS.has(parentName))
  );
}

/**
 * Flush buffered inline content as a <p>. Inter-block whitespace (newlines /
 * spaces between block tags in pretty-printed HTML) is discarded so it does
 * not become empty paragraphs that later serialize as extra <br>s.
 */
function flushInlineP(
  ib: { buf: string },
  out: { buf: string },
  attrs = ''
): boolean {
  const emitted = ib.buf.length > 0 && !isWhitespaceOnly(ib.buf);
  if (emitted) {
    out.buf += `<p${attrs}>${ib.buf}</p>`;
  }
  ib.buf = '';
  return emitted;
}

function flattenBqChildren(
  node: Element,
  ib: { buf: string },
  out: { buf: string },
  inherited: CustomStyle | null
): void {
  for (const child of Array.from(node.childNodes)) {
    flattenBqNode(child, ib, out, inherited);
  }
}

function flattenBqNode(
  node: Node,
  ib: { buf: string },
  out: { buf: string },
  inherited: CustomStyle | null
): void {
  if (isText(node)) {
    walkNode(node, ib, inherited);
    return;
  }
  if (!isElement(node)) return;
  if (isBrNode(node)) {
    // Emit the canonical <br> so it is not silently dropped.
    // With buffered inline content it just terminates the current paragraph.
    if (!flushInlineP(ib, out)) {
      out.buf += '<br>';
    }
    return;
  }
  // A code block can't be nested in a blockquote, so its lines become separate
  // paragraphs. Its inline content is collected whole first (as for a
  // top-level code block), so both newlines and <br>s split it.
  if (isCodeBlockNode(node) && isPurelyInline(node)) {
    flushInlineP(ib, out);
    walkChildren(node, ib, inherited);
    if (hasCodeLineBreak(ib.buf)) {
      out.buf += emitCodeLines(ib.buf, emitAlignment(node, 'p'));
      ib.buf = '';
    } else {
      flushInlineP(ib, out, emitAlignment(node, 'p'));
    }
    return;
  }
  if (isBlockProducing(node) || isBlockquoteNode(node)) {
    flushInlineP(ib, out);
    flattenBqChildren(node, ib, out, inherited);
    // A code block can't be nested in a blockquote, so its lines become
    // separate paragraphs.
    if (isCodeBlockNode(node) && hasCodeLineBreak(ib.buf)) {
      out.buf += emitCodeLines(ib.buf, emitAlignment(node, 'p'));
      ib.buf = '';
      return;
    }
    // The flattened block becomes a <p>; carry over its text-align (if any).
    flushInlineP(ib, out, emitAlignment(node, 'p'));
    return;
  }
  walkNode(node, ib, inherited);
}

// --- List item content flattening ---

type LiCtx = {
  el: Element;
  styles: CssStyles;
  nestedLists: Element[];
  hasEmitted: boolean;
  inherited: CustomStyle | null;
};

function flushLiBuffer(
  ib: { buf: string },
  out: { buf: string },
  ctx: LiCtx
): void {
  // Whitespace around blocks inside an <li> (e.g. `<li>\n<p>a</p>\n</li>`)
  // is layout noise, not an extra list item.
  if (isWhitespaceOnly(ib.buf)) {
    ib.buf = '';
    return;
  }
  out.buf += `<li${emitAttributes(ctx.el, 'li')}>`;
  out.buf += emitStylesOpen(ctx.styles);
  out.buf += ib.buf;
  out.buf += emitStylesClose(ctx.styles);
  out.buf += '</li>';
  ib.buf = '';
  ctx.hasEmitted = true;
}

function flattenLiChildren(
  node: Element,
  ib: { buf: string },
  out: { buf: string },
  ctx: LiCtx
): void {
  for (const child of Array.from(node.childNodes)) {
    flattenLiNode(child, ib, out, ctx);
  }
}

function flattenLiNode(
  node: Node,
  ib: { buf: string },
  out: { buf: string },
  ctx: LiCtx
): void {
  if (isText(node)) {
    walkNode(node, ib, ctx.inherited);
    return;
  }
  if (!isElement(node)) return;

  if (tagName(node) === 'img') {
    const role = ctx.el.getAttribute('role');
    // strip the <img> that Google Docs uses for the display of a checkbox icon
    if (role === 'checkbox') {
      return;
    }
  }

  if (isListNode(node)) {
    ctx.nestedLists.push(node);
    return;
  }
  if (isBrNode(node)) {
    flushLiBuffer(ib, out, ctx);
    return;
  }
  // A code block can't be nested in a list item, so its lines become separate
  // items, like lines split by <br>. Its inline content is collected whole
  // first (as for a top-level code block), so both newlines and <br>s split
  // it. Empty lines are dropped.
  if (isCodeBlockNode(node) && isPurelyInline(node)) {
    flushLiBuffer(ib, out, ctx);
    walkChildren(node, ib, ctx.inherited);
    if (hasCodeLineBreak(ib.buf)) {
      splitCodeLines(ib.buf, (line, hasContent) => {
        if (hasContent) flushLiBuffer({ buf: line }, out, ctx);
      });
      ib.buf = '';
    } else {
      flushLiBuffer(ib, out, ctx);
    }
    return;
  }
  if (isBlockProducing(node) || isBlockquoteNode(node)) {
    flushLiBuffer(ib, out, ctx);
    flattenLiChildren(node, ib, out, ctx);
    // A code block can't be nested in a list item, so its lines become
    // separate items, like lines split by <br>. Empty lines are dropped.
    if (isCodeBlockNode(node) && hasCodeLineBreak(ib.buf)) {
      splitCodeLines(ib.buf, (line, hasContent) => {
        if (hasContent) flushLiBuffer({ buf: line }, out, ctx);
      });
      ib.buf = '';
      return;
    }
    flushLiBuffer(ib, out, ctx);
    return;
  }
  walkNode(node, ib, ctx.inherited);
}

// --- Main walker ---

function walkChildren(
  node: Element,
  out: { buf: string },
  inherited: CustomStyle | null
): void {
  const children = Array.from(node.childNodes);
  const parentIsList = isListNode(node);

  let hasBlock = false;
  for (const c of children) {
    if (isBlockProducing(c)) {
      hasBlock = true;
      break;
    }
  }

  let i = 0;
  while (i < children.length) {
    const child = children[i]!;

    // Flatten list-inside-list
    if (parentIsList && isElement(child) && isListNode(child)) {
      walkChildren(child, out, inherited);
      i++;
      continue;
    }

    // Merge consecutive blockquotes
    if (isElement(child) && isBlockquoteNode(child)) {
      out.buf += '<blockquote>';
      const bqIb = { buf: '' };
      while (i < children.length) {
        const cur = children[i];
        if (!cur || !isElement(cur) || !isBlockquoteNode(cur)) break;
        flattenBqChildren(cur, bqIb, out, inherited);
        i++;
      }
      flushInlineP(bqIb, out);
      out.buf += '</blockquote>';
      continue;
    }

    // Auto-paragraph: group inline runs into <p> when mixed with blocks
    if (
      hasBlock &&
      !parentIsList &&
      !isBlockProducing(child) &&
      !(isElement(child) && isBlockquoteNode(child))
    ) {
      const ib = { buf: '' };
      while (i < children.length) {
        const cur = children[i]!;
        if (
          isBlockProducing(cur) ||
          (isElement(cur) && isBlockquoteNode(cur))
        ) {
          break;
        }
        if (isElement(cur) && isBrNode(cur)) {
          // Whitespace-only buffer is layout noise; treat like empty → <br>
          if (!flushInlineP(ib, out)) {
            out.buf += '<br>';
          }
          i++;
          continue;
        }
        // Transparent inline wrapper for block/bq children
        if (isElement(cur) && hasBlockOrBqChild(cur)) {
          flushInlineP(ib, out);
          walkChildren(cur, out, inherited);
          i++;
          continue;
        }
        walkNode(cur, ib, inherited);
        i++;
      }
      flushInlineP(ib, out);
      continue;
    }

    walkNode(child, out, inherited);
    i++;
  }
}

/** `<br>`, `<br/>` or `<br ...>`. */
const BR_TAG_RE = /^<br[\s/>]/;

/** True if normalized inline HTML has a line break: a newline in text or a
 *  <br>. Newlines inside tags (attribute values) don't count. */
function hasCodeLineBreak(html: string): boolean {
  let i = 0;
  while (i < html.length) {
    if (html[i] === '<') {
      const end = html.indexOf('>', i);
      if (end === -1) return false;
      if (BR_TAG_RE.test(html.slice(i, end + 1))) return true;
      i = end + 1;
      continue;
    }
    if (html[i] === '\n') return true;
    i++;
  }
  return false;
}

/**
 * Splits normalized inline HTML of a code block (from <pre> or <codeblock>)
 * into lines, since line breaks in code are significant. A line break is a
 * newline in text or a <br>. Inline tags open across a break are closed before
 * it and reopened after it. `emitLine` gets each line, with `hasContent` false
 * for an empty one. A trailing empty line (`a\n</pre>`) is dropped, as browsers
 * don't render it either.
 */
function splitCodeLines(
  html: string,
  emitLine: (line: string, hasContent: boolean) => void
): void {
  const openTags: string[] = [];
  let line = '';
  let hasContent = false;

  const flushLine = () => {
    for (let d = openTags.length - 1; d >= 0; d--) {
      const name = openTags[d]!.slice(1).split(/[\s>]/, 1)[0];
      line += `</${name}>`;
    }
    emitLine(line, hasContent);
    line = openTags.join('');
    hasContent = false;
  };

  let i = 0;
  while (i < html.length) {
    if (html[i] === '<') {
      const end = html.indexOf('>', i);
      const tag = end === -1 ? html.slice(i) : html.slice(i, end + 1);
      if (BR_TAG_RE.test(tag)) {
        flushLine();
      } else {
        line += tag;
        if (tag.startsWith('</')) {
          openTags.pop();
        } else if (tag.endsWith('/>')) {
          hasContent = true; // self-closing, e.g. <img />
        } else {
          openTags.push(tag);
        }
      }
      i += tag.length;
      continue;
    }
    if (html[i] === '\n') {
      flushLine();
    } else {
      line += html[i];
      hasContent = true;
    }
    i++;
  }
  if (hasContent) flushLine();
}

/** Emits a code block's inline HTML as one <p> per line (see splitCodeLines).
 *  An empty line becomes <br>. `pAttrs` (e.g. text-align) go on every <p>. */
function emitCodeLines(html: string, pAttrs = ''): string {
  if (!hasCodeLineBreak(html)) return `<p${pAttrs}>${html}</p>`;

  let out = '';
  splitCodeLines(html, (line, hasContent) => {
    out += hasContent ? `<p${pAttrs}>${line}</p>` : '<br>';
  });
  return out;
}

function walkNode(
  node: Node,
  out: { buf: string },
  inherited: CustomStyle | null
): void {
  if (isText(node)) {
    const text = node.textContent ?? '';
    const wrap = !!inherited && !isLayoutWhitespace(node);
    if (wrap) out.buf += emitCustomStyleOpen(inherited);
    out.buf += escapeText(text);
    if (wrap) out.buf += '</span>';
    return;
  }
  if (!isElement(node)) return;

  const name = node.tagName.toLowerCase();

  if (STRIPPED_TAGS.has(name)) return;

  if (isGoogleDocsWrapper(node, name)) {
    walkChildren(node, out, inherited);
    return;
  }

  const outName = canonicalName(name);
  const cls = classifyTag(name);

  // <span>: CSS style → inline tags
  if (name === 'span') {
    const s = parseCssStyle(node.getAttribute('style'));

    // own properties override the inherited ones
    const own = parseCustomStyle(node);
    const style: CustomStyle = {
      fg: own.fg || inherited?.fg || '',
      bg: own.bg || inherited?.bg || '',
      fontSize: own.fontSize || inherited?.fontSize || '',
      fontFamily: own.fontFamily || inherited?.fontFamily || '',
    };

    let childrenStyle = inherited;
    let wrap = false;
    if (!customStyleIsEmpty(own)) {
      // if there are no nested spans deeper, we can emit a wrapper immediately,
      // otherwise we hold off with that and we'll emit span tags deeper, after flattening
      if (hasStyledSpanDescendant(node)) {
        childrenStyle = style;
      } else {
        wrap = true;
        childrenStyle = null;
      }
    }

    // output everything in the correct nested order
    if (wrap) out.buf += emitCustomStyleOpen(style);
    out.buf += emitStylesOpen(s);
    walkChildren(node, out, childrenStyle);
    out.buf += emitStylesClose(s);
    if (wrap) out.buf += '</span>';
    return;
  }

  // <div>: becomes <p> or passes through
  if (name === 'div') {
    const s = parseCssStyle(node.getAttribute('style'));
    if (isPurelyInline(node)) {
      const pb = { buf: '' };
      for (const dc of Array.from(node.childNodes)) {
        if (isElement(dc) && isBrNode(dc)) {
          if (pb.buf.length > 0) {
            out.buf += `<p>${emitStylesOpen(s)}${pb.buf}${emitStylesClose(s)}</p>`;
          } else {
            out.buf += '<br>';
          }
          pb.buf = '';
          continue;
        }
        walkNode(dc, pb, inherited);
      }
      if (pb.buf.length > 0) {
        out.buf += `<p>${emitStylesOpen(s)}${pb.buf}${emitStylesClose(s)}</p>`;
      }
    } else {
      out.buf += emitStylesOpen(s);
      walkChildren(node, out, inherited);
      out.buf += emitStylesClose(s);
    }
    return;
  }

  // Table elements
  if (TABLE_TAGS.has(name)) {
    if (name === 'td' || name === 'th') {
      walkChildren(node, out, inherited);
      // Append space if there is a next element sibling
      let sib: Node | null = node.nextSibling;
      while (sib && !isElement(sib)) sib = sib.nextSibling;
      if (sib) out.buf += ' ';
    } else if (name === 'tr') {
      const row = { buf: '' };
      walkChildren(node, row, inherited);
      if (row.buf.length > 0) {
        out.buf += `<p>${row.buf}</p>`;
      }
    } else {
      walkChildren(node, out, inherited);
    }
    return;
  }

  if (cls === 'pass' || cls === 'skip') {
    walkChildren(node, out, inherited);
    return;
  }

  if (cls === 'self-closing') {
    out.buf += `<${outName}${emitAttributes(node, outName)}`;
    out.buf += outName === 'img' ? ' />' : '>';
    return;
  }

  // inline or block
  const es = extraStyles(parseCssStyle(node.getAttribute('style')), outName);

  // <li>: flatten
  if (outName === 'li') {
    const nestedLists: Element[] = [];
    const liIb = { buf: '' };
    const ctx: LiCtx = {
      el: node,
      styles: es,
      nestedLists,
      hasEmitted: false,
      inherited,
    };
    flattenLiChildren(node, liIb, out, ctx);
    flushLiBuffer(liIb, out, ctx);

    // if nothing emitted - the <li> is empty, we add it manually
    if (!ctx.hasEmitted) {
      out.buf += `<li${emitAttributes(ctx.el, 'li')}></li>`;
    }

    for (const nl of nestedLists) walkChildren(nl, out, inherited);
    return;
  }

  // <codeblock>: wrap inline content in a <p> per line
  if (outName === 'codeblock') {
    out.buf += '<codeblock>';
    if (isPurelyInline(node)) {
      const code = { buf: '' };
      walkChildren(node, code, inherited);
      out.buf += emitCodeLines(code.buf);
    } else {
      walkChildren(node, out, inherited);
    }
    out.buf += '</codeblock>';
    return;
  }

  // Generic block/inline
  out.buf += `<${outName}${emitAttributes(node, outName)}>`;
  out.buf += emitStylesOpen(es);
  walkChildren(node, out, inherited);
  out.buf += emitStylesClose(es);
  out.buf += `</${outName}>`;
}

export function normalizeHtml(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;
  const out = { buf: '' };
  walkChildren(body, out, null);
  return out.buf;
}
