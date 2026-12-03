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

describe('handlePasteExternalHtmlAsText', () => {
  test('pastes external HTML as plain text with the normalizer off', () => {
    const { handled, pasteText } = paste(
      { 'text/html': '<b>a</b>', 'text/plain': 'a' },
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
      'the HTML is the editor HTML',
      { 'text/html': '<html><b>a</b></html>' },
      false,
    ],
    [
      'the HTML is from a TipTap editor',
      { 'text/html': '<p data-pm-slice="1 1 []">a</p>' },
      false,
    ],
  ])(
    'leaves the paste to the editor when %s',
    (_, clipboard, useHtmlNormalizer) => {
      expect(paste(clipboard, useHtmlNormalizer).handled).toBe(false);
    }
  );
});
