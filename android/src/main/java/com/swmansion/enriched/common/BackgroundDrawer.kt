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
import com.swmansion.enriched.common.spans.EnrichedCodeBlockSpan
import com.swmansion.enriched.common.spans.EnrichedCustomStyleSpan
import com.swmansion.enriched.common.spans.EnrichedInlineCodeSpan
import com.swmansion.enriched.common.spans.EnrichedMentionSpan
import com.swmansion.enriched.common.spans.interfaces.EnrichedInlineSpan
import com.swmansion.enriched.text.spans.interfaces.EnrichedTextClickableSpan

// Inline backgrounds are drawn by the view instead of the spans, because spans only get whole-line
// bounds: they cannot limit the background to the text's font height when tall content (e.g. an
// inline image) stretches the line, nor round the corners of a single span.
// Paragraph backgrounds are drawn here as well, so that they stay below the inline ones.
object BackgroundDrawer {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val path = Path()
  private val rect = RectF()
  private val radii = FloatArray(8)
  private val clipBounds = Rect()

  // Order matters: backgrounds of the later span types are drawn on top.
  private val spanTypes =
    arrayOf<Class<out EnrichedInlineSpan>>(
      EnrichedCustomStyleSpan::class.java,
      EnrichedInlineCodeSpan::class.java,
      EnrichedMentionSpan::class.java,
    )

  // TextView builds its layout lazily in its own onDraw, which runs after us.
  // onPreDraw is the public way to make it build the layout earlier, during the first render.
  fun ensureLayout(view: TextView): Layout? {
    view.layout?.let { return it }
    view.onPreDraw()
    return view.layout
  }

  // Mirrors the clip TextView applies before drawing its text, so that backgrounds of scrolled-out
  // text do not paint over the paddings.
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
  ) {
    if (!canvas.getClipBounds(clipBounds)) return

    val firstVisibleLine = layout.getLineForVertical(clipBounds.top)
    val lastVisibleLine = layout.getLineForVertical(clipBounds.bottom)
    val visibleStart = layout.getLineStart(firstVisibleLine)
    val visibleEnd = layout.getLineEnd(lastVisibleLine)

    drawParagraphBackgrounds(canvas, layout, text, style, visibleStart, visibleEnd)
    for (spanType in spanTypes) {
      drawBackgrounds(canvas, layout, text, style, spanType, visibleStart, visibleEnd, firstVisibleLine, lastVisibleLine)
    }
  }

  // Paragraph backgrounds fill the whole width of their lines.
  private fun drawParagraphBackgrounds(
    canvas: Canvas,
    layout: Layout,
    text: Spanned,
    style: EnrichedStyle,
    visibleStart: Int,
    visibleEnd: Int,
  ) {
    val spans = text.getSpans(visibleStart, visibleEnd, EnrichedCodeBlockSpan::class.java)
    for (span in spans) {
      val start = text.getSpanStart(span)
      val end = text.getSpanEnd(span)
      if (start == end) continue

      val top = layout.getLineTop(layout.getLineForOffset(start))
      val bottom = layout.getLineBottom(layout.getLineForOffset(end - 1))
      rect.set(0f, top.toFloat(), layout.width.toFloat(), bottom.toFloat())

      paint.color = style.codeBlockBackgroundColor
      canvas.drawRoundRect(rect, style.codeBlockRadius, style.codeBlockRadius, paint)
    }
  }

  private fun drawBackgrounds(
    canvas: Canvas,
    layout: Layout,
    text: Spanned,
    style: EnrichedStyle,
    spanType: Class<out EnrichedInlineSpan>,
    visibleStart: Int,
    visibleEnd: Int,
    firstVisibleLine: Int,
    lastVisibleLine: Int,
  ) {
    val spans = text.getSpans(visibleStart, visibleEnd, spanType)
    for (span in spans) {
      val (color, radius) = spanBackground(span, style) ?: continue
      drawSpanBackground(
        canvas,
        layout,
        text,
        text.getSpanStart(span),
        text.getSpanEnd(span),
        color,
        radius,
        firstVisibleLine,
        lastVisibleLine,
      )
    }
  }

  private fun spanBackground(
    span: EnrichedInlineSpan,
    style: EnrichedStyle,
  ): Pair<Int, Float>? =
    when (span) {
      is EnrichedCustomStyleSpan -> {
        span.getBackgroundColor()?.let { withOpacity(it) to 0f }
      }

      is EnrichedInlineCodeSpan -> {
        style.inlineCodeBackgroundColor to 0f
      }

      is EnrichedMentionSpan -> {
        style.mentionsStyle[span.getIndicator()]?.let { mentionStyle ->
          mentionBackgroundColor(span, mentionStyle) to mentionStyle.borderRadius
        }
      }

      else -> {
        null
      }
    }

  private fun mentionBackgroundColor(
    span: EnrichedMentionSpan,
    mentionStyle: MentionStyle,
  ): Int {
    val isPressed = (span as? EnrichedTextClickableSpan)?.isPressed == true
    return if (isPressed && mentionStyle.pressBackgroundColor != null) {
      mentionStyle.pressBackgroundColor
    } else {
      mentionStyle.backgroundColor
    }
  }

  private fun drawSpanBackground(
    canvas: Canvas,
    layout: Layout,
    text: Spanned,
    start: Int,
    end: Int,
    color: Int,
    radius: Float,
    firstVisibleLine: Int,
    lastVisibleLine: Int,
  ) {
    if (Color.alpha(color) == 0) return
    paint.color = color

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

      // Limit the background to the text's font height, as tall content stretches the whole line.
      val baseline = layout.getLineBaseline(line)
      val top = maxOf(baseline + textMetrics.ascent, layout.getLineTop(line).toFloat())
      val bottom = minOf(baseline + textMetrics.descent, layout.getLineBottom(line).toFloat())

      rect.set(segmentStart, top, segmentEnd, bottom)

      // Only round the outer ends of a wrapped range.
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
    // Parts of a range can use different fonts (e.g. a custom font size on part of it).
    // We measure each run separately and keep the lowest ascent and the highest descent.
    // This way the drawn background properly covers different fonts within it.
    val metrics = Paint.FontMetrics()
    val textPaint = TextPaint()
    var runStart = start
    while (runStart < end) {
      val runEnd = text.nextSpanTransition(runStart, end, MetricAffectingSpan::class.java)
      textPaint.set(layout.paint)
      text.getSpans(runStart, runEnd, MetricAffectingSpan::class.java).forEach { it.updateMeasureState(textPaint) }
      metrics.ascent = minOf(metrics.ascent, textPaint.ascent())
      metrics.descent = maxOf(metrics.descent, textPaint.descent())
      runStart = runEnd
    }
    return metrics
  }
}
