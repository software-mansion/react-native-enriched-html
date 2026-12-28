package com.swmansion.enriched.common.spans

import android.text.TextPaint
import android.text.style.ClickableSpan
import android.view.View
import com.swmansion.enriched.common.EnrichedStyle
import com.swmansion.enriched.common.spans.interfaces.EnrichedBackgroundSpan
import com.swmansion.enriched.common.spans.interfaces.EnrichedInlineSpan

open class EnrichedMentionSpan(
  private val text: String,
  private val indicator: String,
  private val attributes: Map<String, String>,
  private val enrichedStyle: EnrichedStyle,
) : ClickableSpan(),
  EnrichedInlineSpan,
  EnrichedBackgroundSpan {
  override fun onClick(view: View) {
    // Do nothing. Mentions inside the input are not clickable.
    // We are using `ClickableSpan` to allow the text to be styled as a clickable element.
  }

  override fun updateDrawState(textPaint: TextPaint) {
    super.updateDrawState(textPaint)

    val mentionsStyle = enrichedStyle.mentionsStyle[indicator] ?: return
    textPaint.color = mentionsStyle.color
    textPaint.isUnderlineText = mentionsStyle.underline
    // The mention draws its own background, so drop any text background (e.g. from a custom style)
    // that would otherwise be painted over it.
    textPaint.bgColor = 0
  }

  override fun resolveBackgroundColor(): Int? = enrichedStyle.mentionsStyle[indicator]?.backgroundColor

  override fun resolveBackgroundRadius(): Float = enrichedStyle.mentionsStyle[indicator]?.borderRadius ?: 0f

  fun getAttributes(): Map<String, String> = attributes

  fun getText(): String = text

  fun getIndicator(): String = indicator
}
