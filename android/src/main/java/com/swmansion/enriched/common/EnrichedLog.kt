package com.swmansion.enriched.common

import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.util.RNLog
import com.swmansion.enriched.BuildConfig
import java.lang.ref.WeakReference
import java.util.WeakHashMap

internal object EnrichedLog {
  @Volatile
  private var contextRef: WeakReference<ReactApplicationContext>? = null
  private val reportedWarnings = WeakHashMap<ReactApplicationContext, MutableSet<String>>()

  fun attach(context: ReactApplicationContext) {
    contextRef = WeakReference(context)
  }

  fun warn(
    tag: String,
    message: String,
    cause: Throwable? = null,
    oncePerContext: Boolean = false,
  ) {
    val prefixedMessage = "[EnrichedHTML] $message"
    val context = contextRef?.get()
    if (!BuildConfig.DEBUG || context == null || !context.hasActiveReactInstance()) {
      Log.w(tag, prefixedMessage, cause)
      return
    }

    if (oncePerContext) {
      val firstOccurrence =
        synchronized(reportedWarnings) {
          reportedWarnings.getOrPut(context) { mutableSetOf() }.add(message)
        }
      if (!firstOccurrence) return
    }

    // RNLog accepts only a message. Keep the exception stack trace in logcat.
    if (cause != null) Log.w(tag, prefixedMessage, cause)
    RNLog.w(context, prefixedMessage)
  }
}
