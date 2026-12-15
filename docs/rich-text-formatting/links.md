# Links

A link is a piece of text with a URL attached to it. The editor creates links in
two ways - **automatically**, as the user types something that looks like a URL,
and **manually**, when you call `setLink` on a range of text. The two produce
links that behave differently, so it's worth understanding both.

## Automatic links

By default the editor watches what the user types and turns anything that looks
like a URL into a link on its own - no code required. These are **autolinks**.

Because an autolink is tied to the text that produced it, it stays a link only as
long as that text still matches. The moment the user edits the words, the pattern
no longer holds and the link naturally breaks.

An autolink is always a whole word: the editor links a word only when the
whole word matches the pattern. So `https://example.com,` or
`(https://example.com)` stay as plain text because comma/brackets touch the word.
An image, mention or inline code touching a word counts as part of it too.

### Customizing detection

You control what counts as a link with the
[`linkRegex`](/api-reference/enriched-text-input#linkregex) prop. The default
pattern is the same on every platform. Pass your own `RegExp` to recognize
custom patterns - for example, only `https://` URLs or a custom scheme that
detects URLs like `enriched://home`:

```tsx
// Detect "enriched://" URLs as links.
const linkRegex = /enriched:\/\/\S+/g;

<EnrichedTextInput linkRegex={linkRegex} /* ... */ />;
```

> **Tip**
>
> The detected links don't have to be an actual URL scheme like `https://` or `enriched://`.
> You can freely customize the `linkRegex`, e.g. by setting it to `issue-\d+`, which will
> detect specific phrases, such as `issue-123`.

> **Tip**
>
> You can pass `null` to turn automatic detection
> off entirely.

> **Note**
>
> On iOS and Android the pattern is matched by the platform's native regex engine,
> so not every JavaScript regex feature is available there - variable-width
> lookbehinds, for instance, won't work.

## Manual links

Manual links are applied explicitly with the
[`setLink`](/api-reference/enriched-text-input#setlink) ref method:

```ts
setLink(start: number, end: number, text: string, url: string)
```

It sets a link over the range from `start` to `end`, showing `text` and pointing
at `url`. Unlike an autolink, a manual link is a real, standalone style - the
user can keep editing its text and it stays a link, pointing at the same `url`.

> **Tip**
>
> The three positional arguments line up exactly with the
> `onChangeSelection` event payload, which reports
> the current `start`, `end`, and the `text` it spans. So "link the current
> selection" can be implemented quite simply:

```tsx
const [selection, setSelection] = useState<OnChangeSelectionEvent | null>(null);

// ...
<EnrichedTextInput
  onChangeSelection={e => setSelection(e.nativeEvent)}
  /* ... */
/>;

const addLink = () => {
  if (!selection) return;
  ref.current?.setLink(
    selection.start,
    selection.end,
    selection.text,
    'https://swmansion.com',
  );
};
```

> **Tip**
>
> Passing a different `text` than what's selected replaces the selected text before
> applying the link.

> **Tip**
>
> To strip a link while keeping its text,
> you can call [`removeLink(start, end)`](/api-reference/enriched-text-input#removelink).

> **Caution**
>
> If you are using links with custom URL schemes, e.g. `custom://`, the `linkRegex` used
> for auto-detection might not be enough. On web the built-in sanitization
> will strip your `href` attributes. To prevent this, you also need
> to use [`sanitizationConfig`](/api-reference/enriched-text-input#sanitizationconfig) to whitelist your custom scheme.

## Links in HTML

HTML doesn't say whether a link was added automatically or manually, so when
links are loaded from HTML (`defaultValue`, `setValue` or pasting), the editor
guesses. A link loads as an automatic link only when all of these are true:

* its text is the same as its `href`,
* the whole `href` matches the current [`linkRegex`](/api-reference/enriched-text-input#linkregex),
* it's a whole word: there's whitespace, a line break, or the start or end of
  the paragraph on both sides of it.

Any other link loads as a manual link, so it's kept as it is. For example, in
`foo<a href="https://example.com">https://example.com</a>bar` the link touches
other text, so it loads as a manual link.

Changing the input's props, like `htmlStyle`, never changes the type of links
that are already in it.

## Try it out

The editor below uses a custom `linkRegex` that autolinks `enriched://` URLs - type them and watch it become a link. Then
select some words and hit **Link the selection** to attach a URL manually.
Notice the difference afterward: editing the manual link's text keeps it a link,
while editing an autolinked token breaks it.

## Handling links with events

There are a few events that allow you to handle user interaction with links.

In `EnrichedTextInput`:

* [**`onLinkDetected`**](/api-reference/enriched-text-input#onlinkdetected) fires when the cursor enters or leaves a created link.
* [**`onLinkPress`**](/api-reference/enriched-text-input#onlinkpress) fires when the user clicks a link. Available only on Web.

In `EnrichedText`:

* [**`onLinkPress`**](/api-reference/enriched-text#onlinkpress) fires when the user presses a link.

> **Info**
>
> This page covers creating and detecting links. To change how
> they look, see [Styling the input](/core-functionalities/styling-the-input).
