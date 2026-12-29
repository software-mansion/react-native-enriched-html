import { test, expect } from '@playwright/test';

import {
  editorLocator,
  gotoVisualRegression,
  setEditorHtml,
  setHtmlStyleOverride,
} from '../helpers/visual-regression';

// Inline code and mention backgrounds are drawn over the custom style's one, so
// they fully cover it when opaque and blend with it when translucent. The custom
// style's background is drawn over the codeblock's one and always blends with it.
const HTML = [
  '<html>',
  '<p><span style="background-color: #FF000060;">custom <code>code</code> custom <mention text="@John" indicator="@" id="1">@John</mention> custom</span></p>',
  '<codeblock><p>block <span style="background-color: #FF000060;">custom</span> block</p></codeblock>',
  '</html>',
].join('');

const TRANSLUCENT_BACKGROUNDS = JSON.stringify({
  code: { backgroundColor: 'rgba(255, 255, 0, 0.5)' },
  mention: {
    '@': {
      color: 'green',
      backgroundColor: 'rgba(144, 238, 144, 0.5)',
      textDecorationLine: 'none',
    },
  },
});

test.describe('background colors mixing', () => {
  test('EnrichedTextInput', async ({ page }) => {
    await gotoVisualRegression(page);
    await setEditorHtml(page, HTML);

    const editor = editorLocator(page);
    await expect(editor).toHaveScreenshot(
      'background-colors-mixing-opaque.png'
    );

    await setHtmlStyleOverride(page, TRANSLUCENT_BACKGROUNDS);
    await expect(editor).toHaveScreenshot(
      'background-colors-mixing-translucent.png'
    );
  });

  test('EnrichedText', async ({ page }) => {
    await page.goto('/test-enriched-text');
    await page.fill('[data-testid="test-enriched-text-html-input"]', HTML);
    await page.click('[data-testid="test-enriched-text-set-value-button"]');

    const display = page.locator('[data-testid="test-enriched-text-display"]');
    await expect(display).toContainText('@John');
    await expect(display).toHaveScreenshot(
      'enriched-text-background-colors-mixing-opaque.png'
    );

    await page.fill(
      '[data-testid="test-enriched-text-html-style-override"]',
      TRANSLUCENT_BACKGROUNDS
    );
    await expect(display).toHaveScreenshot(
      'enriched-text-background-colors-mixing-translucent.png'
    );
  });
});
