/** @jest-environment node */

import { imageFormatSamples } from '../constants/imageFormatSamples';
import * as dimensions from '../utils/pastedImageDimensions';
import {
  warnOnUnsupportedImage,
  warnOnUnsupportedImageFile,
} from '../utils/warnOnUnsupportedImage';

const ownerDocument = {
  location: { origin: 'https://example.test' },
} as Document;

beforeEach(() => {
  jest
    .spyOn(dimensions, 'tryImageElementDimensions')
    .mockImplementation(async (src) => {
      const size = src === imageFormatSamples['image/png'] ? 16 : 0;
      return { width: size, height: size };
    });
});

afterEach(() => {
  jest.restoreAllMocks();
});

function sampleBytes(format: keyof typeof imageFormatSamples) {
  const [, sample] = imageFormatSamples[format].split(',');
  return Uint8Array.from(atob(sample ?? ''), (char) => char.charCodeAt(0));
}

test('warns once for unsupported HEIC and leaves other failures silent', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const heic = sampleBytes('image/heic');
  const imageUrl = 'https://example.test/image';
  const fetchImage = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) =>
      String(url) === imageUrl
        ? new Response(heic)
        : new Response(null, { status: 404 })
    );

  const image = { currentSrc: imageUrl, ownerDocument };
  const element = image as HTMLImageElement;
  await warnOnUnsupportedImage(element);
  await warnOnUnsupportedImage(element);
  image.currentSrc = 'https://example.test/missing.png';
  await warnOnUnsupportedImage(element);
  image.currentSrc = 'data:image/png;base64,iVBORw0KGgo=';
  await warnOnUnsupportedImage(element);

  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(
    '[EnrichedHTML] Unsupported inline image format (image/heic) on web.'
  );
  expect(fetchImage).toHaveBeenCalledWith(
    new URL(imageUrl),
    expect.objectContaining({ mode: 'same-origin' })
  );
});

test('skips cross-origin image URLs even with a cross-origin base URL', async () => {
  const fetchImage = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 404 }));

  await warnOnUnsupportedImage({
    currentSrc: 'https://images.example.test/sample.heic',
    baseURI: 'https://images.example.test/',
    ownerDocument,
  } as HTMLImageElement);

  expect(fetchImage).toHaveBeenCalledTimes(0);
});

test.each(['image/heic', 'image/jxl', 'image/tiff'] as const)(
  'warns once per %s blob URL for insertion and for clipboard paste',
  async (format) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchImage = jest.spyOn(globalThis, 'fetch');
    const file = new Blob([sampleBytes(format)], { type: format });
    const inserted = URL.createObjectURL(file);
    const pasted = URL.createObjectURL(file);
    const warning = `[EnrichedHTML] Unsupported inline image format (${format}) on web.`;
    try {
      await warnOnUnsupportedImage({
        currentSrc: inserted,
      } as HTMLImageElement);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenLastCalledWith(warning);

      await Promise.all([
        warnOnUnsupportedImageFile(file, pasted),
        warnOnUnsupportedImage({ currentSrc: pasted } as HTMLImageElement),
      ]);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenLastCalledWith(warning);
      expect(fetchImage).toHaveBeenCalledTimes(1);
    } finally {
      URL.revokeObjectURL(inserted);
      URL.revokeObjectURL(pasted);
    }
  }
);
