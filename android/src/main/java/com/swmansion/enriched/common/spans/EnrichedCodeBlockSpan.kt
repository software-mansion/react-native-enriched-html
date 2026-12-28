package com.swmansion.enriched.common.spans

import android.graphics.Typeface
import android.text.TextPaint
import android.text.style.MetricAffectingSpan
import android.text.style.ParagraphStyle
import com.swmansion.enriched.common.EnrichedStyle
import com.swmansion.enriched.common.spans.interfaces.EnrichedBackgroundSpan
import com.swmansion.enriched.common.spans.interfaces.EnrichedBlockSpan

open class EnrichedCodeBlockSpan(
  private val enrichedStyle: EnrichedStyle,
) : MetricAffectingSpan(),
  ParagraphStyle,
  EnrichedBlockSpan,
  EnrichedBackgroundSpan {
  override fun resolveBackgroundColor(): Int = enrichedStyle.codeBlockBackgroundColor

  override fun resolveBackgroundRadius(): Float = enrichedStyle.codeBlockRadius

  override fun updateDrawState(paint: TextPaint) {
    paint.typeface = Typeface.MONOSPACE
    paint.color = enrichedStyle.codeBlockColor
  }

  override fun updateMeasureState(paint: TextPaint) {
    paint.typeface = Typeface.MONOSPACE
  }
}
