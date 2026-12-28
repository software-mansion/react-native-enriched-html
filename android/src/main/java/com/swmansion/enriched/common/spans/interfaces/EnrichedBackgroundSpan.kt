package com.swmansion.enriched.common.spans.interfaces

// Spans with a background drawn by the BackgroundDrawer.
interface EnrichedBackgroundSpan : EnrichedSpan {
  // Null means that there is no background to draw.
  fun resolveBackgroundColor(): Int?

  fun resolveBackgroundRadius(): Float = 0f
}
