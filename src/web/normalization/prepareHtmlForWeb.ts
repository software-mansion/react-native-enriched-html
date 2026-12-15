import type { SanitizationConfig } from '../../types';
import { isInternalHtml, prepareIncomingHtml } from './incomingHtml';
import { withBaseFontFamilyFallback } from '../styleConversion/enrichedStyleToCSSVariables';

export function prepareHtmlForWeb(
  html: string,
  useHtmlNormalizer: boolean | undefined,
  sanitizationConfig?: SanitizationConfig
): string {
  const isInternal = isInternalHtml(html);
  html = prepareIncomingHtml(html, useHtmlNormalizer, sanitizationConfig);

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  if (isInternal) {
    removeLayoutWhitespace(doc.body);
  }
  wrapBareLiContentInParagraph(doc);
  checkboxHtmlToWeb(doc);
  addFontFamilyFallback(doc);

  return doc.body.innerHTML;
}

/*
 * The editor's HTML can be pretty-printed. That whitespace would render as empty
 * lines, so drop whitespace-only text outside of text tags.
 */
function removeLayoutWhitespace(body: HTMLElement) {
  const containers = [
    body,
    ...body.querySelectorAll('ul, ol, blockquote, codeblock'),
  ];
  for (const container of containers) {
    for (const node of Array.from(container.childNodes)) {
      // ASCII whitespace only.
      if (
        node.nodeType === Node.TEXT_NODE &&
        /^[ \t\n\r\f]*$/.test(node.textContent ?? '')
      ) {
        node.remove();
      }
    }
  }
}

/*
 * Native list format:
 *   <ul>
 *     <li>foo</li>
 *     <li></li>
 *   </ul>
 *
 * Web-native, with <p> wrappers to display the content correctly:
 *   <ul>
 *     <li>
 *       <p>foo</p>
 *     </li>
 *     <li>
 *       <p></p>
 *     </li>
 *   </ul>
 */
function wrapBareLiContentInParagraph(doc: Document) {
  // Target only standard lists (ignore checkbox lists, as they get wrapped in <label> later)
  const listItems = doc.querySelectorAll(
    'ul:not([data-type="checkbox"]) > li, ol > li'
  );

  listItems.forEach((li) => {
    if (li.firstElementChild?.tagName.toUpperCase() === 'P') return;

    const nodesToWrap: Node[] = [];
    const childNodes = Array.from(li.childNodes);

    for (const node of childNodes) {
      if (
        node.nodeType === Node.ELEMENT_NODE &&
        ['UL', 'OL'].includes((node as Element).tagName.toUpperCase())
      ) {
        break;
      }
      nodesToWrap.push(node);
    }

    if (nodesToWrap.length === 0 && childNodes.length > 0) return;

    const p = doc.createElement('p');

    li.insertBefore(p, childNodes[0] || null);

    nodesToWrap.forEach((node) => p.appendChild(node));
  });
}

/*
 * Native checkbox format (as produced by the editor):
 *   <ul data-type="checkbox">
 *     <li checked>foo</li>
 *     <li>bar</li>
 *   </ul>
 *
 * Web-native, display-only format (the <li> keeps `checked`, so copying part
 * of an item, without its <input>, still knows the item's state):
 *   <ul data-type="checkbox">
 *     <li checked>
 *       <input type="checkbox" checked>
 *       <label>foo</label>
 *     </li>
 *     <li>
 *       <input type="checkbox">
 *       <label>bar</label>
 *     </li>
 *   </ul>
 */
function checkboxHtmlToWeb(doc: Document) {
  doc.querySelectorAll('ul[data-type="checkbox"]').forEach((ul) => {
    ul.querySelectorAll('li').forEach((li) => {
      const checked = li.hasAttribute('checked');
      const labelContent = li.innerHTML;

      li.innerHTML =
        `<input type="checkbox"${checked ? ' checked' : ''}>` +
        `<label>${labelContent}</label>`;
    });
  });
}

function addFontFamilyFallback(doc: Document) {
  doc.querySelectorAll<HTMLElement>('span[style]').forEach((span) => {
    const fontFamily = span.style.fontFamily;
    if (fontFamily) {
      span.style.fontFamily = withBaseFontFamilyFallback(fontFamily);
    }
  });
}
