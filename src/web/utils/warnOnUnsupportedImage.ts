import { imageFormatSamples } from '../constants/imageFormatSamples';
import { tryImageElementDimensions } from './pastedImageDimensions';

const HEADER_LIMIT = 4096;
const MAX_CHECKED_BLOB_URLS = 100;
type ImageFormat = 'image/avif' | 'image/heic' | 'image/jxl' | 'image/tiff';
const browserSupport = new Map<
  keyof typeof imageFormatSamples,
  Promise<boolean>
>();
const checkedSources = new WeakMap<HTMLImageElement, string>();
const checkedBlobUrls = new Set<string>();

function formatFromHeader(bytes: Uint8Array): ImageFormat | undefined {
  // JPEG XL can begin with a raw codestream or a container signature box.
  if (bytes[0] === 0xff && bytes[1] === 0x0a) return 'image/jxl';
  if (bytes.length < 4) return undefined;

  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = header.getUint32(0);
  if (
    bytes.length >= 12 &&
    signature === 12 &&
    header.getUint32(4) === 0x4a584c20 &&
    header.getUint32(8) === 0x0d0a870a
  ) {
    return 'image/jxl';
  }

  // TIFF and BigTIFF each have a little-endian and a big-endian signature.
  switch (signature) {
    case 0x49492a00:
    case 0x4d4d002a:
    case 0x49492b00:
    case 0x4d4d002b:
      return 'image/tiff';
  }

  if (bytes.length < 16) return undefined;
  const boxSize = signature;
  const tag = (offset: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + 4));

  // ISO BMFF: the major brand precedes the minor version and compatible brands.
  if (
    tag(4) !== 'ftyp' ||
    boxSize < 16 ||
    boxSize % 4 ||
    boxSize > bytes.length
  ) {
    return undefined;
  }

  for (let offset = 8; offset < boxSize; offset += offset === 8 ? 8 : 4) {
    const brand = tag(offset);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
  }
  return undefined;
}

function browserDisplays(format: keyof typeof imageFormatSamples) {
  let probe = browserSupport.get(format);
  if (!probe) {
    probe = tryImageElementDimensions(imageFormatSamples[format]).then(
      ({ width }) => width > 0
    );
    browserSupport.set(format, probe);
  }
  return probe;
}

async function warnFromHeader(bytes: Uint8Array) {
  const format = formatFromHeader(bytes);
  // A PNG control keeps a policy blocking data URLs from looking like missing format support.
  if (
    format &&
    (await browserDisplays('image/png')) &&
    !(await browserDisplays(format))
  ) {
    console.warn(
      `[EnrichedHTML] Unsupported inline image format (${format}) on web.`
    );
  }
}

function shouldCheckBlobUrl(url: string) {
  if (checkedBlobUrls.has(url)) return false;
  checkedBlobUrls.add(url);
  if (checkedBlobUrls.size > MAX_CHECKED_BLOB_URLS) {
    const oldest = checkedBlobUrls.values().next().value;
    if (oldest !== undefined) checkedBlobUrls.delete(oldest);
  }
  return true;
}

export async function warnOnUnsupportedImageFile(file: Blob, blobUrl: string) {
  if (!shouldCheckBlobUrl(blobUrl)) return;
  try {
    await warnFromHeader(
      new Uint8Array(await file.slice(0, HEADER_LIMIT).arrayBuffer())
    );
  } catch {
    // The warning is optional when the format cannot be verified.
  }
}

async function readUrlHeader(url: URL) {
  const response = await fetch(url, {
    // Keep HTTP(S) redirects on the page's origin too.
    mode: url.protocol === 'blob:' ? undefined : 'same-origin',
    headers: { Range: `bytes=0-${HEADER_LIMIT - 1}` },
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return;
  }

  const reader = response.body.getReader();
  const header = new Uint8Array(HEADER_LIMIT);
  let length = 0;
  try {
    // Some servers ignore Range and send the whole image.
    while (length < HEADER_LIMIT) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, HEADER_LIMIT - length);
      header.set(chunk, length);
      length += chunk.length;
    }
    return header.subarray(0, length);
  } finally {
    await reader.cancel();
  }
}

export async function warnOnUnsupportedImage(img: HTMLImageElement) {
  const src = img.currentSrc || img.getAttribute('src');
  if (!src || checkedSources.get(img) === src) return;
  checkedSources.set(img, src);

  try {
    const prefix = /^data:[^,]*;base64,/i.exec(src)?.[0];
    if (prefix) {
      const header = atob(
        src.slice(
          prefix.length,
          prefix.length + Math.ceil(HEADER_LIMIT / 3) * 4
        )
      );
      await warnFromHeader(
        Uint8Array.from(header, (char) => char.charCodeAt(0))
      );
      return;
    }

    const url = new URL(src, img.baseURI);
    if (url.protocol === 'blob:') {
      if (!shouldCheckBlobUrl(url.href)) return;
    } else if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.origin !== img.ownerDocument.location?.origin
    ) {
      return;
    }
    const header = await readUrlHeader(url);
    if (header) await warnFromHeader(header);
  } catch {
    // A malformed data URL or a blocked request can leave the format unknown.
  }
}
