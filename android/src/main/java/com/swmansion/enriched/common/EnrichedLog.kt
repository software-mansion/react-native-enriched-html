package com.swmansion.enriched.common

import android.content.Context
import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContext
import com.facebook.react.util.RNLog
import com.swmansion.enriched.BuildConfig
import java.lang.ref.WeakReference
import java.util.WeakHashMap

internal object EnrichedLog {
  // Spans and image workers can warn without a view context.
  @Volatile
  private var contextRef: WeakReference<ReactApplicationContext>? = null
  private val reportedWarnings = WeakHashMap<ReactContext, MutableSet<String>>()

  fun attach(context: ReactApplicationContext) {
    contextRef = WeakReference(context)
  }

  fun warn(
    tag: String,
    message: String,
    cause: Throwable? = null,
    context: Context? = null,
    oncePerContext: Boolean = false,
  ) {
    val reactContext = context as? ReactContext ?: contextRef?.get()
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
