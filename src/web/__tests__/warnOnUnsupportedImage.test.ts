/** @jest-environment node */

import { imageFormatSamples } from '../constants/imageFormatSamples';
import * as dimensions from '../utils/pastedImageDimensions';
import {
  warnOnUnsupportedImage,
  warnOnUnsupportedImageFile,
} from '../utils/warnOnUnsupportedImage';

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
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) =>
      String(url) === imageUrl
        ? new Response(heic)
        : new Response(null, { status: 404 })
    );

  const image = { currentSrc: imageUrl };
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
