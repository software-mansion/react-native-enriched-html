package com.swmansion.enriched.common

import android.graphics.Color

internal const val DEFAULT_BACKGROUND_OPACITY = 80

// iOS draws the selection highlight with the selection color at 20% opacity,
// apply the same to opaque selection colors so both platforms look alike
internal const val DEFAULT_SELECTION_OPACITY = 51

internal fun withOpacity(
  color: Int,
  alpha: Int = DEFAULT_BACKGROUND_OPACITY,
): Int {
  if (Color.alpha(color) != 255) return color
  val a = alpha.coerceIn(0, 255)
  return (color and 0x00FFFFFF) or (a shl 24)
}
