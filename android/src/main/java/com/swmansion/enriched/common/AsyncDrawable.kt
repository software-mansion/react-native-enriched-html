package com.swmansion.enriched.common

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import androidx.core.graphics.drawable.DrawableCompat
import androidx.core.graphics.drawable.toDrawable
import com.swmansion.enriched.R

class AsyncDrawable(
  url: String,
  targetWidthPx: Int,
  targetHeightPx: Int,
  private var placeholderTintColor: Int,
) : Drawable() {
  private var internalDrawable: Drawable = Color.TRANSPARENT.toDrawable()

  var isLoaded = false
    private set

  var isShowingPlaceholder = false
    private set

  var onLoaded: (() -> Unit)? = null

  init {
    internalDrawable.bounds = bounds
    EnrichedImageLoader.load(url, targetWidthPx, targetHeightPx, ::onImageLoaded)
  }

  private fun onImageLoaded(drawable: Drawable?) {
    internalDrawable = drawable ?: ResourceManager.getDrawableResource(R.drawable.broken_image)
    isShowingPlaceholder = drawable == null
    if (isShowingPlaceholder) DrawableCompat.setTint(internalDrawable, placeholderTintColor)
    internalDrawable.bounds = bounds
    isLoaded = true
    onLoaded?.invoke()
  }

  fun applyPlaceholderTint(color: Int) {
    placeholderTintColor = color

    if (!isShowingPlaceholder) return

    DrawableCompat.setTint(internalDrawable, color)
  }

  override fun draw(canvas: Canvas) {
    internalDrawable.draw(canvas)
  }

  override fun setAlpha(alpha: Int) {
    internalDrawable.alpha = alpha
  }

  override fun setColorFilter(colorFilter: ColorFilter?) {
    internalDrawable.colorFilter = colorFilter
  }

  @Deprecated("Deprecated in Java")
  override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

  override fun setBounds(
    left: Int,
    top: Int,
    right: Int,
    bottom: Int,
  ) {
    super.setBounds(left, top, right, bottom)
    internalDrawable.setBounds(left, top, right, bottom)
  }
}
