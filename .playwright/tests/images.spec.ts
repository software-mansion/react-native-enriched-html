import { test, expect, type Page } from '@playwright/test';

import {
  expectImagesLoaded,
  routeWideImage,
  WIDE_IMAGE_SRC,
  wideImageTag,
} from '../helpers/images';
import { toolbarButton } from '../helpers/toolbar';
import {
  editorLocator,
  focusEnrichedEditable,
  getSerializedHtml,
  gotoVisualRegression,
  setEditorHtml,
} from '../helpers/visual-regression';

const VISIBILITY_TIMEOUT_MS = 15_000;

test.describe('images', () => {
  test.beforeEach(async ({ page }) => {
    await gotoVisualRegression(page);

    const routePattern = '**/pw-e2e-ok.png';
    const pngBody = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    await page.route(routePattern, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: pngBody,
      });
    });
  });

  test('empty src shows placeholder only', async ({ page }) => {
    const snapshotName = 'images-placeholder-empty-src.png';
    await setEditorHtml(
      page,
      '<html><p>Hi <img src="/pw-e2e-broken.png" width="40" height="40" /> bye</p></html>'
    );

    await expect(page.locator('[data-eti-image-placeholder]')).toBeVisible({
      timeout: VISIBILITY_TIMEOUT_MS,
    });
    await expect(page.locator('.eti-inline-image-img')).toHaveCount(0);
    await expect(editorLocator(page)).toHaveScreenshot(snapshotName);
  });

  test('broken image URL shows placeholder after onError', async ({ page }) => {
    const routePattern = '**/pw-e2e-broken.png';
    const snapshotName = 'images-placeholder-broken-url.png';
    await page.route(routePattern, (route) => route.abort());

    await setEditorHtml(
      page,
      '<html><p><img src="/pw-e2e-broken.png" width="40" height="40" /></p></html>'
    );

    await expect(page.locator('[data-eti-image-placeholder]')).toBeVisible({
      timeout: VISIBILITY_TIMEOUT_MS,
    });
    await expect(page.locator('.eti-inline-image-img')).toHaveCount(0);

    await expect(editorLocator(page)).toHaveScreenshot(snapshotName);
  });

  test('real PNG shows img element', async ({ page }) => {
    const snapshotName = 'images-inline-routed-png.png';

    await setEditorHtml(
      page,
      '<html><p><img src="/pw-e2e-ok.png" width="32" height="32" /></p></html>'
    );

    await expect(page.locator('.eti-inline-image-img')).toBeVisible({
      timeout: VISIBILITY_TIMEOUT_MS,
    });
    await expect(page.locator('[data-eti-image-placeholder]')).toHaveCount(0);

    await expect(editorLocator(page)).toHaveScreenshot(snapshotName);
  });

  test('image attrs round-trip in serialized HTML', async ({ page }) => {
    await setEditorHtml(
      page,
      '<html><p><img src="https://example.com/pic.png" width="120" height="60" alt="x" /></p></html>'
    );

    await expect
      .poll(async () => getSerializedHtml(page))
      .toMatch(/<img[^>]*src="https:\/\/example\.com\/pic\.png"/i);
    await expect
      .poll(async () => getSerializedHtml(page))
      .toMatch(/width="120"/i);
    await expect
      .poll(async () => getSerializedHtml(page))
      .toMatch(/height="60"/i);
    await expect
      .poll(async () => getSerializedHtml(page))
      .not.toMatch(/alt="x"/i);
  });

  test.describe('visual: image with blocks and lists', () => {
    const visualBlockListCases = [
      {
        name: 'paragraph with placeholder image',
        snapshot: 'images-paragraph-placeholder.png',
        html: '<html><p>Before <img src="/pw-e2e-broken.png" width="40" height="40" /> after</p></html>',
      },
      {
        name: 'blockquote with placeholder image',
        snapshot: 'images-blockquote-placeholder.png',
        html: '<html><blockquote><p>Before <img src="/pw-e2e-broken.png" width="40" height="40" /> after</p></blockquote></html>',
      },
      {
        name: 'unordered list item with placeholder image',
        snapshot: 'images-ul-placeholder.png',
        html: '<html><ul><li><p>Item <img src="/pw-e2e-broken.png" width="40" height="40" /> end</p></li></ul></html>',
      },
      {
        name: 'ordered list item with placeholder image',
        snapshot: 'images-ol-placeholder.png',
        html: '<html><ol><li><p>Step <img src="/pw-e2e-broken.png" width="40" height="40" /> done</p></li></ol></html>',
      },
      {
        name: 'loaded image inside list (routed PNG)',
        snapshot: 'images-loaded-in-list.png',
        html: '<html><ul><li><p>See <img src="/pw-e2e-ok.png" width="28" height="28" /> tiny</p></li></ul></html>',
      },
      {
        name: 'placeholder image inside checkbox list',
        snapshot: 'images-checkbox-list-placeholder.png',
        html: '<html><ul data-type="checkbox"><li checked>Before <img src="/pw-e2e-broken.png" width="40" height="40" /> after</li></ul></html>',
      },
    ] as const;

    for (const row of visualBlockListCases) {
      test(row.name, async ({ page }) => {
        await setEditorHtml(page, row.html);

        await expect(page.locator('.eti-inline-image')).toBeVisible({
          timeout: VISIBILITY_TIMEOUT_MS,
        });

        await expect(editorLocator(page)).toHaveScreenshot(row.snapshot);
      });
    }
  });

  test.describe('visual: image wider than the line is clamped', () => {
    test.beforeEach(async ({ page }) => {
      await routeWideImage(page);
    });

    const loadedCases = [
      {
        name: 'in a paragraph',
        snapshot: 'images-clamped-paragraph.png',
        html: `<html><p>Before ${wideImageTag} after</p></html>`,
      },
      {
        name: 'next to the indent of blockquote and every list type',
        snapshot: 'images-clamped-indented.png',
        html: [
          '<html>',
          `<blockquote><p>${wideImageTag}</p></blockquote>`,
          `<ul><li><p>${wideImageTag}</p></li></ul>`,
          `<ol><li><p>${wideImageTag}</p></li></ol>`,
          `<ul data-type="checkbox"><li>${wideImageTag}</li></ul>`,
          '</html>',
        ].join(''),
      },
    ] as const;

    for (const row of loadedCases) {
      test(row.name, async ({ page }) => {
        await setEditorHtml(page, row.html);
        await expectImagesLoaded(page.locator('.eti-inline-image-img'));

        await expect(editorLocator(page)).toHaveScreenshot(row.snapshot);
      });
    }

    test('placeholder', async ({ page }) => {
      await setEditorHtml(
        page,
        '<html><p>Before <img src="/pw-e2e-broken.png" width="600" height="150" /> after</p></html>'
      );

      await expect(page.locator('[data-eti-image-placeholder]')).toBeVisible({
        timeout: VISIBILITY_TIMEOUT_MS,
      });

      await expect(editorLocator(page)).toHaveScreenshot(
        'images-clamped-placeholder.png'
      );
    });
  });

  test.describe('zero height stays collapsed', () => {
    async function renderedHeight(page: Page, selector: string) {
      return page
        .locator(selector)
        .evaluate((el) => el.getBoundingClientRect().height);
    }

    test('loaded image', async ({ page }) => {
      await routeWideImage(page);
      await setEditorHtml(
        page,
        `<html><p><img src="${WIDE_IMAGE_SRC}" width="120" height="0" /></p></html>`
      );
      await expectImagesLoaded(page.locator('.eti-inline-image-img'));

      expect(await renderedHeight(page, '.eti-inline-image-img')).toBe(0);
    });

    test('placeholder', async ({ page }) => {
      await setEditorHtml(
        page,
        '<html><p><img src="/pw-e2e-broken.png" width="120" height="0" /></p></html>'
      );
      await expect(page.locator('[data-eti-image-placeholder]')).toHaveCount(
        1,
        { timeout: VISIBILITY_TIMEOUT_MS }
      );

      expect(await renderedHeight(page, '[data-eti-image-placeholder]')).toBe(
        0
      );
    });
  });

  test('strip marks on image: bold italic strike underline code leave img unwrapped', async ({
    page,
  }) => {
    const expectedHtml =
      '<html><p><code><b><i><u><s>Alpha </s></u></i></b></code><img src="/pw-e2e-broken.png" width="48" height="48"/><code><b><i><u><s> Beta</s></u></i></b></code></p></html>';
    const toolbarOrder = [
      'bold',
      'italic',
      'strikeThrough',
      'underline',
      'inlineCode',
    ] as const;

    await setEditorHtml(
      page,
      '<html><p>Alpha <img src="/pw-e2e-broken.png" width="48" height="48"/> Beta</p></html>'
    );

    await expect(page.locator('.eti-inline-image')).toBeVisible({
      timeout: VISIBILITY_TIMEOUT_MS,
    });

    for (const key of toolbarOrder) {
      const editor = await focusEnrichedEditable(page);
      await page.waitForTimeout(10);
      await editor.press('ControlOrMeta+A');
      await toolbarButton(page, key).click();
      await expect
        .poll(
          async () => {
            const cls =
              (await toolbarButton(page, key).getAttribute('class')) ?? '';
            return cls.includes('toolbar-btn--active');
          },
          { timeout: VISIBILITY_TIMEOUT_MS }
        )
        .toBe(true);
    }

    await expect.poll(async () => getSerializedHtml(page)).toBe(expectedHtml);
  });

  test.describe('image without width/height', () => {
    const naturalWidth = 160;
    const naturalHeight = 120;
    const src = '/pw-e2e-natural.svg';
    const html = `<html><p>text<img src="${src}" /></p></html>`;

    // Holds the response back so a test can act before the image has loaded.
    async function routeDelayedImage(page: Page) {
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(`**${src}`, async (route) => {
        await released;
        await route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${naturalWidth}" height="${naturalHeight}"/>`,
        });
      });
      return release;
    }

    test('adopts the natural size once loaded', async ({ page }) => {
      const release = await routeDelayedImage(page);
      await setEditorHtml(page, html);

      const img = page.locator('.eti-inline-image-img');
      await expect(img).toHaveAttribute('width', '80');
      release();

      await expect(img).toHaveAttribute('width', String(naturalWidth));
      await expect(img).toHaveAttribute('height', String(naturalHeight));
      await expect
        .poll(async () => getSerializedHtml(page))
        .toContain(`width="${naturalWidth}" height="${naturalHeight}"`);
    });

    test('sizes an image pasted with text and undoes the paste in one step', async ({
      page,
    }) => {
      const release = await routeDelayedImage(page);
      const initialHtml = '<html><p>Existing text</p></html>';
      const pastedText = 'Pasted text';

      try {
        await setEditorHtml(page, initialHtml);
        await expect.poll(() => getSerializedHtml(page)).toBe(initialHtml);
        const editor = await focusEnrichedEditable(page);
        await page.keyboard.press('Control+End');
        await page.evaluate(
          async ({ imagePath, text }) => {
            const imageUrl = new URL(imagePath, window.location.href).href;
            await navigator.clipboard.write([
              new ClipboardItem({
                'text/plain': new Blob([text], { type: 'text/plain' }),
                'text/html': new Blob(
                  [`<p>${text} <img src="${imageUrl}"></p>`],
                  { type: 'text/html' }
                ),
              }),
            ]);
          },
          { imagePath: src, text: pastedText }
        );

        // Keep the initial content and the paste in separate history groups.
        await page.waitForTimeout(600);
        await page.keyboard.press('ControlOrMeta+v');

        const img = page.locator('.eti-inline-image-img');
        await expect(editor).toContainText(pastedText);
        await expect(img).toHaveAttribute('width', '80');

        // Load after the history group closes so a recorded size change would
        // take a separate Undo.
        await page.waitForTimeout(600);
        release();
        await expect
          .poll(async () => (await img.boundingBox())?.width)
          .toBe(naturalWidth);
        await expect
          .poll(() => getSerializedHtml(page))
          .toContain(`width="${naturalWidth}" height="${naturalHeight}"`);

        await page.keyboard.press('ControlOrMeta+z');
        await expect(img).toHaveCount(0);
        await expect.poll(() => getSerializedHtml(page)).toBe(initialHtml);
      } finally {
        release();
      }
    });

    test('keeps the image selected while it loads', async ({ page }) => {
      const release = await routeDelayedImage(page);
      await setEditorHtml(page, html);

      const img = page.locator('.eti-inline-image-img');
      // An <img> that is still loading has no height, so click its node view.
      await page.locator('.node-image').click();
      await expect(page.locator('.ProseMirror-selectednode')).toHaveCount(1);
      release();
      await expect(img).toHaveAttribute('width', String(naturalWidth));

      await page.keyboard.press('Backspace');

      await expect(img).toHaveCount(0);
      await expect
        .poll(async () => getSerializedHtml(page))
        .toBe('<html><p>text</p></html>');
    });
  });
});
