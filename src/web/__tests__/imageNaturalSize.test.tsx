import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EnrichedTextInput } from '../EnrichedTextInput';
import type { EnrichedTextInputInstance } from '../../types';

jest.mock('../EnrichedText.css', () => ({}));

describe('EnrichedTextInput image without width/height', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function mount(defaultValue: string) {
    const ref = createRef<EnrichedTextInputInstance>();
    act(() => {
      root.render(<EnrichedTextInput ref={ref} defaultValue={defaultValue} />);
    });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    return ref.current!;
  }

  async function loadImage(img: HTMLImageElement, w: number, h: number) {
    Object.defineProperty(img, 'naturalWidth', { value: w });
    Object.defineProperty(img, 'naturalHeight', { value: h });
    await act(async () => {
      img.dispatchEvent(new Event('load'));
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    });
  }

  test('adopts the natural size once the image has loaded', async () => {
    const input = await mount(
      '<html><p>text</p><img src="https://example.com/a.png"/></html>'
    );
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('width')).toBe('80');

    await loadImage(img, 640, 480);

    const after = container.querySelector('img') as HTMLImageElement;
    expect(after.getAttribute('width')).toBe('640');
    expect(after.getAttribute('height')).toBe('480');
    const html = await input.getHTML();
    expect(html).toContain('width="640"');
    expect(html).toContain('height="480"');
  });

  test('keeps an explicit width and height', async () => {
    const input = await mount(
      '<html><img src="https://example.com/a.png" width="100" height="50"/></html>'
    );
    const img = container.querySelector('img') as HTMLImageElement;
    await loadImage(img, 640, 480);
    const html = await input.getHTML();
    expect(html).toContain('width="100"');
    expect(html).toContain('height="50"');
  });

  test('undo does not revert the natural size', async () => {
    const input = await mount(
      '<html><p>text</p><img src="https://example.com/a.png"/></html>'
    );
    const img = container.querySelector('img') as HTMLImageElement;
    // Load after history's group delay (500ms) so the size update would be a
    // separate undo step if it were recorded.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
    await loadImage(img, 640, 480);
    const pm = container.querySelector('.ProseMirror') as HTMLElement;
    await act(async () => {
      pm.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          code: 'KeyZ',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    // Undo must act on the user's change (the initial content), not just
    // revert the size update and leave the image in place.
    const html = await input.getHTML();
    expect(html).not.toContain('<img');
  });
});
