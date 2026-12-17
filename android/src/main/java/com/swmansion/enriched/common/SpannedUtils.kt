package com.swmansion.enriched.common

import android.text.Spanned
import android.text.style.LeadingMarginSpan
import com.swmansion.enriched.common.spans.EnrichedImageSpan

internal fun Spanned.paragraphLeadingMargin(index: Int): Int {
  if (index < 0 || index > length) {
    return 0
  }

  val paragraphStart = lastIndexOf('\n', index - 1) + 1
  val paragraphEnd = indexOf('\n', index).let { if (it == -1) length else it }

  return getSpans(paragraphStart, paragraphEnd, LeadingMarginSpan::class.java)
    .sumOf { maxOf(it.getLeadingMargin(true), it.getLeadingMargin(false)) }
}

// Sets the width images get clamped down to
internal fun CharSequence?.setImagesContainerWidth(containerWidth: Int) {
  if (containerWidth <= 0 || this !is Spanned) return

  getSpans(0, length, EnrichedImageSpan::class.java)
    .forEach { it.containerWidth = containerWidth }
}
