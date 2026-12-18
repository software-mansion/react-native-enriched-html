# Inline images

Aside from just styled text, the library offers much more. This includes inline images - pictures embedded straight into the text flow.

## Inserting an image

You can insert it explicitly with the [`setImage`](/api-reference/enriched-text-input#setimage) ref method:

```ts
setImage(src: string, width: number, height: number)
```

* `src` - an absolute file path or a remote image URL.
* `width` / `height` - the size the image should render at.

The image gets inserted at the current selection, replacing any
selected text.

```tsx
const insertImage = () => {
  ref.current?.setImage('https://picsum.photos/320/160', 160, 80);
};
```

> **Note**
>
> You are responsible for the `width` and `height` you pass - the editor does not
> measure the image for you, so if you want to preserve a picture's aspect ratio you
> need to compute it yourself before calling `setImage`.

## When the source can't load

If the `src` can't be resolved - a broken URL, a missing file - the editor doesn't
error out and renders a static placeholder in the image's place instead.

## Try it out

Place the cursor in the input and insert an image. The first button inserts a real
photo from [Lorem Picsum](https://picsum.photos) at a matching size; the second
points at a source that doesn't exist, so you get the fallback placeholder rather
than a crash.

> **Info**
>
> Images can also arrive by pasting rather than through `setImage` - the editor
> surfaces those through the [`onPasteImages`](/api-reference/enriched-text-input#onpasteimages) event, which hands you each image's URI,
> MIME type, and dimensions so you can upload or resize before inserting.

## Handling image presses

When rendering content with [`EnrichedText`](/core-functionalities/rendering-rich-text),
use [**`onImagePress`**](/api-reference/enriched-text#onimagepress) to react when
the user taps an inline image. The callback receives the image's URI and
dimensions. No visual feedback is applied on press.

## Caching remote images

For sensitive images, configure your server to send `Cache-Control: no-store`.
`Cache-Control: private` still allows the device to cache the image.
Signing out does not automatically clear that cache.
On iOS, clearing `URLCache.shared` does not clear the dedicated inline image cache.

If you allow caching and the same URL returns different images based on session
cookies, send `Vary: Cookie`. On iOS and Android, simultaneous requests for
the same URL share one download. Use a distinct URL per account if users can
switch accounts during a download.

## Image format support

For inline images shared across web, iOS, and Android, we recommend **JPEG, PNG, GIF, or still WebP**.

> **Note**
>
> The iOS and Android columns cover iOS 17 or later and Android 12 or later.
> Older supported versions, starting at iOS 15.1 and Android 7.0, may display fewer formats.

| Format                                    | Chrome and Firefox (desktop)                    | Safari                                     | iOS 17.0+                                            | Android 12.0+                          |
| ----------------------------------------- | ----------------------------------------------- | ------------------------------------------ | ---------------------------------------------------- | -------------------------------------- |
|                 |                                          |                                     |                                               |                                 |
|                  |                                          |                                     |                                               |                                 |
|                  |                                          |                                     |                        |          |
|         |                                          |                                     |                                               |                                 |
|  |                                          |  |                                               |                                 |
|                 |                   |              |  |      |
|  |                                           |                 |                                               |  |
|                  |                                          |                                     |                                                |                                  |
|      |  |                 |                                               |                                  |
|   |                                           |                                     |                                               |                                  |
|         |                                          |                                     |                                               |                                 |
|    |                                          |                                     |                                               |                                 |

On iOS, use the Safari column for browsers that use WebKit.
