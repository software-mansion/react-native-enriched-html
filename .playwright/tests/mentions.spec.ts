import { test, expect, type Page } from '@playwright/test';
import {
  editorLocator,
  gotoVisualRegression,
  setEditorHtml,
} from '../helpers/visual-regression';

test.setTimeout(90_000);

const sel = {
  editorContent: '[data-testid="mention-test-editor"] .eti-editor',
  eventType: '[data-testid="mention-event-type"]',
  eventIndicator: '[data-testid="mention-event-indicator"]',
  eventText: '[data-testid="mention-event-text"]',
  lastEndEvent: '[data-testid="mention-last-end-event"]',
  htmlOutput: '[data-testid="mention-html-output"]',
  detectedCount: '[data-testid="mention-detected-count"]',
  detectedText: '[data-testid="mention-detected-text"]',
  detectedIndicator: '[data-testid="mention-detected-indicator"]',
  blurTarget: '[data-testid="mention-blur-target"]',
  setUserButton: '[data-testid="mention-set-user-button"]',
  setChannelButton: '[data-testid="mention-set-channel-button"]',
  startUserButton: '[data-testid="mention-start-user-button"]',
  startChannelButton: '[data-testid="mention-start-channel-button"]',
  removeInvalidToggle: '[data-testid="mention-remove-invalid-toggle"]',
} as const;

async function gotoMentionTest(page: Page): Promise<void> {
  await page.goto('/test-mentions');
  await page.waitForSelector(sel.editorContent);
}

function mentionEditor(page: Page) {
  return page.locator(sel.editorContent);
}

function eventType(page: Page) {
  return page.locator(sel.eventType);
}
function eventIndicator(page: Page) {
  return page.locator(sel.eventIndicator);
}
function eventText(page: Page) {
  return page.locator(sel.eventText);
}
function lastEndEvent(page: Page) {
  return page.locator(sel.lastEndEvent);
}
function htmlOutput(page: Page) {
  return page.locator(sel.htmlOutput);
}
function detectedCount(page: Page) {
  return page.locator(sel.detectedCount);
}
function detectedText(page: Page) {
  return page.locator(sel.detectedText);
}
function detectedIndicator(page: Page) {
  return page.locator(sel.detectedIndicator);
}

test('@ triggers start event', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await expect(eventType(page)).toHaveText('start');
  await expect(eventIndicator(page)).toHaveText('@');
  await expect(eventText(page)).toHaveText('');
});

test('# triggers start event', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('#', { delay: 80 });
  await expect(eventType(page)).toHaveText('start');
  await expect(eventIndicator(page)).toHaveText('#');
});

test('query text updates on each keystroke', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@Jane', { delay: 80 });
  await expect(eventText(page)).toHaveText('Jane');
});

test('one space in query keeps mention active', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@a ', { delay: 80 });
  await expect(eventType(page)).toHaveText('change');
});

test('two spaces end the mention', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@a  ', { delay: 80 });
  await expect(eventType(page)).toHaveText('end');
});

test('blur ends an active mention', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@Jane', { delay: 80 });
  await page.locator(sel.blurTarget).click();
  await expect(eventType(page)).toHaveText('end');
});

test('setMention outputs correct HTML attributes', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await expect
    .poll(async () => {
      const html = await htmlOutput(page).textContent();
      return (
        html?.includes('indicator="@"') &&
        html?.includes('text="Jane"') &&
        html?.includes('id="1"')
      );
    })
    .toBe(true);
});

test('typing after setMention is not wrapped in mention', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await expect
    .poll(async () =>
      (await htmlOutput(page).textContent())?.includes('<mention')
    )
    .toBe(true);
  await editor.click();
  await editor.press('End');
  await editor.pressSequentially(' more', { delay: 80 });
  await expect
    .poll(async () => {
      const html = await htmlOutput(page).textContent();
      return (
        html?.includes('Jane</mention>') && !html?.includes('more</mention>')
      );
    })
    .toBe(true);
});

test('setMention with # indicator outputs correct HTML attributes', async ({
  page,
}) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('#', { delay: 80 });
  await page.locator(sel.setChannelButton).click();
  await expect
    .poll(async () => {
      const html = await htmlOutput(page).textContent();
      return (
        html?.includes('indicator="#"') &&
        html?.includes('text="general"') &&
        html?.includes('id="42"')
      );
    })
    .toBe(true);
});

test('startMention (user) fires onStartMention', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await page.locator(sel.startUserButton).click();
  await expect(eventType(page)).toHaveText('start');
  await expect(eventIndicator(page)).toHaveText('@');
});

test('startMention (channel) fires onStartMention', async ({ page }) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await page.locator(sel.startChannelButton).click();
  await expect(eventType(page)).toHaveText('start');
  await expect(eventIndicator(page)).toHaveText('#');
});

test('entering a mention fires onMentionDetected with correct data', async ({
  page,
}) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await expect
    .poll(async () =>
      (await htmlOutput(page).textContent())?.includes('<mention')
    )
    .toBe(true);
  await editor.click();
  await editor.press('End');
  await editor.press('ArrowLeft'); // skip trailing space after mention
  await editor.press('ArrowLeft'); // caret inside mention text
  await expect(detectedCount(page)).toHaveText('1');
  await expect(detectedText(page)).toHaveText('Jane');
  await expect(detectedIndicator(page)).toHaveText('@');
});

test('moving within the same mention does not re-fire onMentionDetected', async ({
  page,
}) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await expect
    .poll(async () =>
      (await htmlOutput(page).textContent())?.includes('<mention')
    )
    .toBe(true);
  await editor.click();
  await editor.press('End');
  await editor.press('ArrowLeft');
  await editor.press('ArrowLeft'); // enter mention - count = 1
  await editor.press('ArrowLeft'); // move within mention
  await editor.press('ArrowRight'); // move within mention
  await expect(detectedCount(page)).toHaveText('1');
});

test('moving out of a mention fires clear onMentionDetected', async ({
  page,
}) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await expect
    .poll(async () =>
      (await htmlOutput(page).textContent())?.includes('<mention')
    )
    .toBe(true);
  await editor.click();
  await editor.press('End');
  await editor.press('ArrowLeft'); // skip trailing space after mention
  await editor.press('ArrowLeft'); // caret inside mention text
  await expect(detectedCount(page)).toHaveText('1');
  await editor.press('End');
  await editor.press('Enter');
  await expect(detectedCount(page)).toHaveText('2');
  await expect(detectedText(page)).toHaveText('');
  await expect(detectedIndicator(page)).toHaveText('');
});

test('mention renders correctly', async ({ page }) => {
  await gotoVisualRegression(page);
  await setEditorHtml(
    page,
    '<html><p>Hello <mention indicator="@" text="@Jane" id="1">@Jane</mention> world</p></html>'
  );
  await expect(editorLocator(page)).toHaveScreenshot('mention-visual.png');
});

test('switching to a different mention starts it and ends the previous one', async ({
  page,
}) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('foo #g ', { delay: 80 });
  await expect(eventType(page)).toHaveText('change');
  await expect(eventIndicator(page)).toHaveText('#');
  await editor.pressSequentially('@', { delay: 80 });
  await expect(eventType(page)).toHaveText('start');
  await expect(eventIndicator(page)).toHaveText('@');
  await expect(lastEndEvent(page)).toHaveText('#');
  await editor.press('ArrowLeft');
  await editor.press('ArrowLeft'); // back to the '#' mention
  await expect(eventType(page)).toHaveText('change');
  await expect(eventIndicator(page)).toHaveText('#');
  await expect(lastEndEvent(page)).toHaveText('@');
  await editor.press('ArrowLeft');
  await editor.press('ArrowLeft');
  await editor.press('ArrowLeft'); // leaving the '#' mention
  await expect(eventType(page)).toHaveText('end');
  await expect(eventIndicator(page)).toHaveText('#');
});

test("inserting a mention between text doesn't produce a double space", async ({
  page,
}) => {
  await gotoMentionTest(page);
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('example ', { delay: 80 });
  await editor.pressSequentially(' test', { delay: 80 });
  for (let i = 0; i < 5; i++) {
    await editor.press('ArrowLeft');
  }
  await editor.press('@');
  await page.locator(sel.setUserButton).click();
  await page.waitForTimeout(2000);
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(
      '<html><p>example <mention text="Jane" indicator="@" id="1">Jane</mention> test</p></html>'
    );
});

// Inserts "Jane" plus the space setMention adds, then moves the caret
// `steps` characters left from the end: 1 is right after the mention,
// 3 is between "Ja" and "ne"
async function insertMentionAndMoveLeft(
  page: Page,
  steps: number
): Promise<void> {
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('@', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await expect
    .poll(async () =>
      (await htmlOutput(page).textContent())?.includes('<mention')
    )
    .toBe(true);
  await editor.press('End');
  for (let i = 0; i < steps; i++) {
    await editor.press('ArrowLeft');
  }
}

test('typing inside a mention keeps its text by default', async ({ page }) => {
  await gotoMentionTest(page);
  await insertMentionAndMoveLeft(page, 3);
  await mentionEditor(page).press('x');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p>Jaxne </p></html>');
});

test('removeInvalidMentionContent: typing inside a mention removes it', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertMentionAndMoveLeft(page, 3);
  await mentionEditor(page).press('x');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p> </p></html>');
});

test('removeInvalidMentionContent: backspace inside a mention removes it', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertMentionAndMoveLeft(page, 3);
  await mentionEditor(page).press('Backspace');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p> </p></html>');
});

test('removeInvalidMentionContent: typing right after a mention keeps it', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertMentionAndMoveLeft(page, 1);
  await mentionEditor(page).press('x');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(
      '<html><p><mention text="Jane" indicator="@" id="1">Jane</mention>x </p></html>'
    );
});

test('removeInvalidMentionContent: replacing everything keeps only the new text', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('Hi @', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await editor.press('End');
  await editor.pressSequentially('and more', { delay: 40 });
  await editor.press('ControlOrMeta+a');
  await editor.press('x');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p>x</p></html>');
});

test('removeInvalidMentionContent: replacing a selection around a mention keeps only the new text', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('Hi @', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await editor.press('End');
  await editor.pressSequentially('end', { delay: 40 });
  // "Hi Jane end": select "i Jane e"
  await editor.press('Home');
  await editor.press('ArrowRight');
  for (let i = 0; i < 8; i++) {
    await editor.press('Shift+ArrowRight');
  }
  await editor.press('Z');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p>HZnd</p></html>');
});

test('removeInvalidMentionContent: replacing exactly a mention keeps the new text', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  const editor = mentionEditor(page);
  await editor.click();
  await editor.pressSequentially('Hi @', { delay: 80 });
  await page.locator(sel.setUserButton).click();
  await editor.press('End');
  await editor.pressSequentially('end', { delay: 40 });
  // "Hi Jane end": select "Jane"
  await editor.press('Home');
  for (let i = 0; i < 3; i++) {
    await editor.press('ArrowRight');
  }
  for (let i = 0; i < 4; i++) {
    await editor.press('Shift+ArrowRight');
  }
  await editor.press('Z');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p>Hi Z end</p></html>');
});

const pasteCases = [
  {
    name: 'a valid mention split by formatting is kept',
    pasted: 'a <mention text="@Jane" indicator="@">@Ja<b>ne</b></mention> z',
    expected: 'a <mention text="@Jane" indicator="@">@Ja<b>ne</b></mention> z',
  },
  {
    name: 'a mention that does not match its text is removed',
    pasted: 'a <mention text="@Jane" indicator="@">@Jake</mention> z',
    expected: 'a  z',
  },
];

for (const { name, pasted, expected } of pasteCases) {
  test(`removeInvalidMentionContent: pasting, ${name}`, async ({ page }) => {
    await gotoMentionTest(page);
    await page.locator(sel.removeInvalidToggle).click();
    const editor = page.locator(
      '[data-testid="mention-test-editor"] .ProseMirror'
    );
    await editor.click();
    await editor.evaluate((el, html) => {
      const data = new DataTransfer();
      data.setData('text/html', html);
      el.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        })
      );
    }, pasted);
    await expect
      .poll(async () => await htmlOutput(page).textContent())
      .toEqual(`<html><p>${expected}</p></html>`);
  });
}

const JANE = '<mention text="Jane" indicator="@" id="1">Jane</mention>';

// "Jane Jane " with both as mentions and the caret at the start
async function insertTwoMentions(page: Page): Promise<void> {
  const editor = mentionEditor(page);
  await editor.click();
  for (let i = 1; i <= 2; i++) {
    await editor.pressSequentially('@', { delay: 80 });
    await page.locator(sel.setUserButton).click();
    await expect
      .poll(async () => await htmlOutput(page).textContent())
      .toEqual(`<html><p>${`${JANE} `.repeat(i)}</p></html>`);
    await editor.press('End');
  }
  await editor.press('Home');
}

async function moveRight(page: Page, steps: number): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await mentionEditor(page).press('ArrowRight');
  }
  // the editor picks up the new caret position asynchronously
  await page.waitForTimeout(200);
}

test('removeInvalidMentionContent: equal mentions that end up touching are kept', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertTwoMentions(page);
  await moveRight(page, 4);
  await mentionEditor(page).press('Delete');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(`<html><p>${JANE.replace('>Jane<', '>JaneJane<')} </p></html>`);
});

test('removeInvalidMentionContent: editing one of two touching equal mentions keeps the other', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertTwoMentions(page);
  await moveRight(page, 4);
  await mentionEditor(page).press('Delete');
  await moveRight(page, 2);
  await mentionEditor(page).press('x');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(`<html><p>${JANE} </p></html>`);
});

test('removeInvalidMentionContent: a space typed between touching equal mentions keeps both', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertTwoMentions(page);
  await moveRight(page, 4);
  await mentionEditor(page).press('Delete');
  await mentionEditor(page).press('Space');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(`<html><p>${JANE} ${JANE} </p></html>`);
});

test('removeInvalidMentionContent: undo brings the removed mention back', async ({
  page,
}) => {
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertMentionAndMoveLeft(page, 3);
  await page.waitForTimeout(700);
  await mentionEditor(page).press('x');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual('<html><p> </p></html>');
  await mentionEditor(page).press('ControlOrMeta+z');
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(`<html><p>${JANE} </p></html>`);
});

test('removeInvalidMentionContent: undo and redo restore touching equal mentions', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await gotoMentionTest(page);
  await page.locator(sel.removeInvalidToggle).click();
  await insertTwoMentions(page);
  await moveRight(page, 4);
  await mentionEditor(page).press('Delete');
  const touching = `<html><p>${JANE.replace('>Jane<', '>JaneJane<')} </p></html>`;
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(touching);
  // longer than the history's grouping delay
  await page.waitForTimeout(700);
  await moveRight(page, 2);
  await mentionEditor(page).press('Backspace');
  const edited = `<html><p>${JANE} </p></html>`;
  await expect
    .poll(async () => await htmlOutput(page).textContent())
    .toEqual(edited);
  for (const [key, html] of [
    ['ControlOrMeta+z', touching],
    ['ControlOrMeta+Shift+z', edited],
  ] as const) {
    await mentionEditor(page).press(key);
    await expect
      .poll(async () => await htmlOutput(page).textContent())
      .toEqual(html);
  }
  expect(errors).toEqual([]);
});
