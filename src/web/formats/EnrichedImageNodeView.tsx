import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { BROKEN_IMAGE_PATH_D } from '../constants/brokenImageGlyph';
import { warnOnUnsupportedImage } from '../utils/warnOnUnsupportedImage';

const IMAGE_FALLBACK_SIZE = 80;

function BrokenImageGlyph() {
  return (
    <svg
      viewBox="0 0 960 960"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden
      focusable="false"
      className="eti-inline-image-broken-glyph"
    >
      <path fill="currentColor" d={BROKEN_IMAGE_PATH_D} />
    </svg>
  );
}

function dim(value: unknown): number | undefined {
  if (value == null) return undefined;
  if (typeof value === 'number' && !Number.isNaN(value)) return value;
  const n = parseFloat(String(value));
  return Number.isNaN(n) ? undefined : n;
}

export function EnrichedImageNodeView({
  node,
  editor,
  getPos,
}: ReactNodeViewProps) {
  const src = ((node.attrs.src as string | null | undefined) ?? '').trim();
  const rawW = dim(node.attrs.width);
  const rawH = dim(node.attrs.height);
  const [errored, setErrored] = useState(false);
  const showPlaceholder = src.length === 0 || errored;

  const placeholderW = rawW ?? IMAGE_FALLBACK_SIZE;
  const placeholderH = rawH ?? IMAGE_FALLBACK_SIZE;

  // A zero dimension makes the ratio invalid
  const sizeStyle: CSSProperties =
    placeholderW > 0 && placeholderH > 0
      ? {
          width: placeholderW,
          aspectRatio: `${placeholderW} / ${placeholderH}`,
        }
      : { width: placeholderW, height: placeholderH };

  if (showPlaceholder) {
    return (
      <NodeViewWrapper
        as="span"
        className="eti-inline-image eti-inline-image--placeholder"
        style={sizeStyle}
        data-eti-image-placeholder=""
      >
        <BrokenImageGlyph />
      </NodeViewWrapper>
    );
  }

  let imgDims: { width?: number; height?: number };
  let imgStyle: CSSProperties | undefined;

  if (rawW != null && rawH != null) {
    imgDims = { width: rawW, height: rawH };
    // Keeps the given ratio when max-width shrinks the image
    imgStyle =
      rawW > 0 && rawH > 0
        ? { height: 'auto', aspectRatio: `${rawW} / ${rawH}` }
        : undefined;
  } else if (rawH != null) {
    imgDims = { height: rawH };
    imgStyle = { width: 'auto' };
  } else {
    imgDims = { width: rawW ?? IMAGE_FALLBACK_SIZE };
    imgStyle = { height: 'auto' };
  }

  return (
    <NodeViewWrapper as="span" className="eti-inline-image">
      <img
        {...imgDims}
        src={src}
        alt=""
        className="eti-inline-image-img"
        style={imgStyle}
        contentEditable={false}
        draggable={false}
        onLoad={
          rawW == null && rawH == null
            ? (e) => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth > 0 && naturalHeight > 0) {
                  const pos = getPos();
                  if (pos == null) return;
                  const { view } = editor;
                  if (!view.state.doc.nodeAt(pos)) return;
                  // Attribute-only steps keep a NodeSelection on the image,
                  // unlike setNodeMarkup which replaces the node.
                  // Not undoable: otherwise Ctrl+Z reverts the image to the
                  // fallback size instead of undoing the user's last action.
                  view.dispatch(
                    view.state.tr
                      .setNodeAttribute(pos, 'width', naturalWidth)
                      .setNodeAttribute(pos, 'height', naturalHeight)
                      .setMeta('addToHistory', false)
                  );
                }
              }
            : undefined
        }
        onError={({ currentTarget }) => {
          setErrored(true);
          warnOnUnsupportedImage(currentTarget);
        }}
      />
    </NodeViewWrapper>
  );
}
