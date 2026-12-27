import { expect, type Locator, type Page } from '@playwright/test';

export const WIDE_IMAGE_SRC = '/pw-e2e-wide.svg';
export const WIDE_IMAGE_WIDTH = 600;
export const WIDE_IMAGE_HEIGHT = 150;

// Wider than any test screen, with a circle in the middle so a changed
// aspect ratio shows up as a squashed circle or letterboxing bands
const WIDE_IMAGE_SVG = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE_IMAGE_WIDTH}" height="${WIDE_IMAGE_HEIGHT}" viewBox="0 0 ${WIDE_IMAGE_WIDTH} ${WIDE_IMAGE_HEIGHT}">`,
  `<rect width="${WIDE_IMAGE_WIDTH}" height="${WIDE_IMAGE_HEIGHT}" fill="#3b82f6"/>`,
  `<circle cx="${WIDE_IMAGE_WIDTH / 2}" cy="${WIDE_IMAGE_HEIGHT / 2}" r="${WIDE_IMAGE_HEIGHT * 0.4}" fill="#f97316"/>`,
  '</svg>',
].join('');

export const wideImageTag = `<img src="${WIDE_IMAGE_SRC}" width="${WIDE_IMAGE_WIDTH}" height="${WIDE_IMAGE_HEIGHT}" />`;

export async function routeWideImage(page: Page): Promise<void> {
  await page.route(`**${WIDE_IMAGE_SRC}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: WIDE_IMAGE_SVG,
    })
  );
}

export async function expectImagesLoaded(images: Locator): Promise<void> {
  await expect
    .poll(() =>
      images.evaluateAll(
        (els) =>
          els.length > 0 &&
          els.every((el) => {
            const img = el as HTMLImageElement;
            return img.complete && img.naturalWidth > 0;
          })
      )
    )
    .toBe(true);
}
