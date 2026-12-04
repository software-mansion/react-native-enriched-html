import type { EditorView } from '@tiptap/pm/view';
import { handlePasteExternalHtmlAsText } from '../utils/pasteExternalHtmlAsText';

function paste(
  clipboard: Record<string, string>,
  useHtmlNormalizer: boolean
): { handled: boolean; pasteText: jest.Mock } {
  const pasteText = jest.fn();
  const view = { pasteText } as unknown as EditorView;
  const event = {
    clipboardData: { getData: (type: string) => clipboard[type] ?? '' },
  } as unknown as ClipboardEvent;
  const handled = handlePasteExternalHtmlAsText(view, event, useHtmlNormalizer);
  return { handled, pasteText };
}

// The clipboard HTML format of Windows Chromium.
const windowsClipboardHtml = (fragment: string) =>
  `<html>\r\n<body>\r\n<!--StartFragment-->${fragment}<!--EndFragment-->\r\n</body>\r\n</html>`;

describe('handlePasteExternalHtmlAsText', () => {
  test.each([
    ['plain external HTML', '<b>a</b>'],
    ['external HTML from Windows Chromium', windowsClipboardHtml('<b>a</b>')],
    ['HTML from another ProseMirror editor', '<p data-pm-slice="1 1 []">a</p>'],
    [
      'HTML that only mentions the marker in its text',
      '<p><b>data-enriched-clipboard</b></p>',
    ],
  ])('pastes %s as plain text with the normalizer off', (_, html) => {
    const { handled, pasteText } = paste(
      { 'text/html': html, 'text/plain': 'a' },
      false
    );
    expect(handled).toBe(true);
    expect(pasteText).toHaveBeenCalledWith('a');
  });

  test('pastes nothing when there is no plain text', () => {
    const { handled, pasteText } = paste({ 'text/html': '<b>a</b>' }, false);
    expect(handled).toBe(true);
    expect(pasteText).not.toHaveBeenCalled();
  });

  test.each([
    ['the normalizer is on', { 'text/html': '<b>a</b>' }, true],
    ['there is no HTML', { 'text/plain': 'a' }, false],
    [
      'the HTML is copied from our components',
      { 'text/html': '<p data-enriched-clipboard="">a</p>' },
      false,
    ],
    [
      'the HTML is copied from our components on Windows Chromium',
      {
        'text/html': windowsClipboardHtml(
          '<ul data-pm-slice="1 1 []"><li data-enriched-clipboard="">a</li></ul>'
        ),
      },
      false,
    ],
  ])(
    'leaves the paste to the editor when %s',
    (_, clipboard, useHtmlNormalizer) => {
      expect(paste(clipboard, useHtmlNormalizer).handled).toBe(false);
    }
  );
});
