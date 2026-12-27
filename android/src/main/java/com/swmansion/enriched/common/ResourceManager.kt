package com.swmansion.enriched.common

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Resources
import android.graphics.drawable.Drawable
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.drawable.DrawableCompat
import java.io.File

object ResourceManager {
  private var appContext: Context? = null

  fun init(context: Context) {
    this.appContext = context.applicationContext
  }

  private val context: Context
    get() = checkNotNull(appContext) { "ResourceManager not initialized! Call init() first." }

  internal fun getCacheDir(): File = context.cacheDir

  @SuppressLint("UseCompatLoadingForDrawables")
  fun getDrawableResource(id: Int): Drawable {
    val image = ResourcesCompat.getDrawable(context.resources, id, null)
    val finalImage = image ?: Resources.getSystem().getDrawable(android.R.drawable.ic_menu_report_image)

    // We call mutate() to make this drawable mutable. We allow mutating the tint color
    // of the placeholders, and without that call, the tint color would not be updated
    // properly on older Android versions
    return DrawableCompat.wrap(finalImage.mutate())
  }
}
