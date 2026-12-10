package com.swmansion.enriched.common

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.text.Layout
import android.text.Spanned
import android.text.TextPaint
import android.text.style.MetricAffectingSpan
import android.widget.TextView
import com.swmansion.enriched.common.spans.EnrichedImageSpan
import com.swmansion.enriched.common.spans.EnrichedMentionSpan

// Mention backgrounds are drawn by the view instead of the span, because spans only get whole-line
// bounds and cannot round the corners of a single mention.
object MentionBackgroundDrawer {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val path = Path()
  private val rect = RectF()
  private val radii = FloatArray(8)
  private val clipBounds = Rect()

  fun ensureLayout(view: TextView): Layout? {
    view.layout?.let { return it }
    view.onPreDraw()
    return view.layout
  }

  fun clipToTextBounds(
    canvas: Canvas,
    view: TextView,
    layout: Layout,
  ) {
    val scrollX = view.scrollX
    val scrollY = view.scrollY
    val verticalSpace = view.height - view.compoundPaddingTop - view.compoundPaddingBottom
    val maxScrollY = layout.height - verticalSpace

    val clipLeft = (view.compoundPaddingLeft + scrollX).toFloat()
    val clipTop = if (scrollY == 0) 0f else (view.extendedPaddingTop + scrollY).toFloat()
    val clipRight = (view.width - view.compoundPaddingRight + scrollX).toFloat()
    val clipBottom =
      (view.height + scrollY - if (scrollY == maxScrollY) 0 else view.extendedPaddingBottom)
        .toFloat()

    canvas.clipRect(clipLeft, clipTop, clipRight, clipBottom)
  }

  // Must be called with the canvas translated to the layout origin and clipped to the visible text
  // area before the text is drawn. Only lines inside the clip are drawn.
  fun draw(
    canvas: Canvas,
    layout: Layout,
    text: Spanned,
    style: EnrichedStyle,
    backgroundColorFor: (EnrichedMentionSpan, MentionStyle) -> Int = { _, mentionStyle ->
      mentionStyle.backgroundColor
    }, // lambda to handle press state bg color for enrichedText
  ) {
    if (!canvas.getClipBounds(clipBounds)) return

    val firstVisibleLine = layout.getLineForVertical(clipBounds.top)
    val lastVisibleLine = layout.getLineForVertical(clipBounds.bottom)
    val visibleStart = layout.getLineStart(firstVisibleLine)
    val visibleEnd = layout.getLineEnd(lastVisibleLine)

    val spans = text.getSpans(visibleStart, visibleEnd, EnrichedMentionSpan::class.java)
    for (span in spans) {
      val mentionStyle = style.mentionsStyle[span.getIndicator()] ?: continue
      val color = backgroundColorFor(span, mentionStyle)
      if (Color.alpha(color) == 0) continue

      val start = text.getSpanStart(span)
      val end = text.getSpanEnd(span)

      paint.color = color
      drawSpanBackground(
        canvas,
        layout,
        text,
        start,
        end,
        mentionStyle.borderRadius,
        firstVisibleLine,
        lastVisibleLine,
      )
    }
  }

  private fun drawSpanBackground(
    canvas: Canvas,
    layout: Layout,
    text: Spanned,
    start: Int,
    end: Int,
    radius: Float,
    firstVisibleLine: Int,
    lastVisibleLine: Int,
  ) {
    val firstLine = layout.getLineForOffset(start)
    val lastLine = layout.getLineForOffset(end - 1)
    val textMetrics = textMetrics(layout, text, start, end)

    for (line in maxOf(firstLine, firstVisibleLine)..minOf(lastLine, lastVisibleLine)) {
      val isFirst = line == firstLine
      val isLast = line == lastLine

      val segmentStart =
        if (isFirst) layout.getPrimaryHorizontal(start) else layout.getLineLeft(line)
      val segmentEnd =
        if (isLast) {
          layout.getPrimaryHorizontal(end)
        } else {
          layout.getLineRight(line)
        }

      var top = layout.getLineTop(line).toFloat()
      var bottom = layout.getLineBottom(line).toFloat()

      // A tall inline image stretches the whole line, so wrap only the text in that case.
      if (hasImageTallerThanText(layout, text, line, textMetrics)) {
        val baseline = layout.getLineBaseline(line)
        top = baseline + textMetrics.ascent
        bottom = baseline + textMetrics.descent
      }

      rect.set(segmentStart, top, segmentEnd, bottom)

      // Only round the outer ends of a wrapped mention.
      val leftRadius = if (isFirst) radius else 0f
      val rightRadius = if (isLast) radius else 0f
      // top-left
      radii[0] = leftRadius
      radii[1] = leftRadius
      // top-right
      radii[2] = rightRadius
      radii[3] = rightRadius
      // bottom-right
      radii[4] = rightRadius
      radii[5] = rightRadius
      // bottom-left
      radii[6] = leftRadius
      radii[7] = leftRadius

      path.reset()
      path.addRoundRect(rect, radii, Path.Direction.CW)
      canvas.drawPath(path, paint)
    }
  }

  private fun textMetrics(
    layout: Layout,
    text: Spanned,
    start: Int,
    end: Int,
  ): Paint.FontMetrics {
    // Apply the spans covering the mention, so that e.g. heading font sizes are respected.
    val textPaint = TextPaint(layout.paint)
    text.getSpans(start, end, MetricAffectingSpan::class.java).forEach { it.updateMeasureState(textPaint) }
    return textPaint.fontMetrics
  }

  private fun hasImageTallerThanText(
    layout: Layout,
    text: Spanned,
    line: Int,
    textMetrics: Paint.FontMetrics,
  ): Boolean =
    text
      .getSpans(layout.getLineStart(line), layout.getLineEnd(line), EnrichedImageSpan::class.java)
      .any { it.drawable.bounds.height() > -textMetrics.ascent }
}
