package com.swmansion.enriched.common

import android.content.Context
import android.util.Log
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.util.RNLog
import com.swmansion.enriched.BuildConfig
import java.util.WeakHashMap

internal object EnrichedLog {
  private val reportedWarnings = WeakHashMap<ReactContext, MutableSet<String>>()

  // Views on different surfaces can share a single React instance.
  fun owner(context: Context?): ReactContext? =
    when (context) {
      is ThemedReactContext -> context.reactApplicationContext
      is ReactContext -> context
      else -> null
    }

  fun warn(
    tag: String,
    message: String,
    cause: Throwable? = null,
    context: Context?,
    oncePerContext: Boolean = false,
  ) {
    val reactContext = owner(context)
    if (!BuildConfig.DEBUG || reactContext == null) {
      Log.w(tag, message, cause)
      return
    }

    if (oncePerContext && reactContext.hasActiveReactInstance()) {
      val firstOccurrence =
        synchronized(reportedWarnings) {
          reportedWarnings.getOrPut(reactContext) { mutableSetOf() }.add(message)
        }
      if (!firstOccurrence) return
    }

    // RNLog accepts only a message. Keep the exception stack trace in logcat.
    if (cause != null) Log.w(tag, cause)
    RNLog.w(reactContext, "[EnrichedHTML] $message")
  }
}
