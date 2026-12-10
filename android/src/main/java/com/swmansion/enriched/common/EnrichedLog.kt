package com.swmansion.enriched.common

import android.content.Context
import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContext
import com.facebook.react.util.RNLog
import com.swmansion.enriched.BuildConfig
import java.lang.ref.WeakReference

internal object EnrichedLog {
  // Spans and image workers can warn without a view context.
  @Volatile
  private var contextRef: WeakReference<ReactApplicationContext>? = null

  fun attach(context: ReactApplicationContext) {
    contextRef = WeakReference(context)
  }

  fun warn(
    tag: String,
    message: String,
    cause: Throwable? = null,
    context: Context? = null,
  ) {
    val reactContext = context as? ReactContext ?: contextRef?.get()
    if (!BuildConfig.DEBUG || reactContext == null) {
      Log.w(tag, message, cause)
      return
    }

    // RNLog accepts only a message. Keep the exception stack trace in logcat.
    if (cause != null) Log.w(tag, cause)
    RNLog.w(reactContext, "[EnrichedHTML] $message")
  }
}
