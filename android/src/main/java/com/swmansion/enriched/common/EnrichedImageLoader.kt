package com.swmansion.enriched.common

import android.content.res.Resources
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.graphics.drawable.toDrawable
import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.network.ReactCookieJarContainer
import okhttp3.Cache
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.JavaNetCookieJar
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal object EnrichedImageLoader {
  private const val TAG = "EnrichedImageLoader"
  private const val CACHE_SIZE_BYTES = 10L * 1024 * 1024

  private val client by lazy {
    val base = OkHttpClientProvider.getOkHttpClient()
    val builder = base.newBuilder()
    if (base.callTimeoutMillis == 0) {
      builder.callTimeout(60, TimeUnit.SECONDS)
    }
    if (base.cache == null) {
      val directory = File(ResourceManager.getCacheDir(), "enriched-inline-images")
      builder.cache(Cache(directory, CACHE_SIZE_BYTES))
    }
    builder.build()
  }

  private val webViewClient by lazy {
    val cookies = ReactCookieJarContainer()
    cookies.setCookieJar(JavaNetCookieJar(ForwardingCookieHandler()))
    client.newBuilder().cookieJar(cookies).build()
  }

  // React Native has no public getter. A configured delegate can also return an empty list.
  private val cookieDelegateField by lazy {
    runCatching {
      ReactCookieJarContainer::class.java.getDeclaredField("cookieJar").apply { isAccessible = true }
    }.getOrNull()
  }

  private fun clientForRequest(): OkHttpClient {
    val cookies = client.cookieJar
    if (cookies !is ReactCookieJarContainer) return client

    // The app can install a delegate after the first request. Keep its jar if inspection fails.
    val field = cookieDelegateField ?: return client
    val useWebView = runCatching { field.get(cookies) == null }.getOrDefault(false)
    return if (useWebView) webViewClient else client
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val decodeExecutor = Executors.newFixedThreadPool(2)

  private class Target(
    val width: Int,
    val height: Int,
    val callback: (Drawable?) -> Unit,
  )

  private val pending = mutableMapOf<String, MutableList<Target>>()

  /** Share the download across display sizes. OkHttp handles freshness and revalidation. */
  fun load(
    uri: String,
    targetWidthPx: Int,
    targetHeightPx: Int,
    callback: (Drawable?) -> Unit,
  ) {
    synchronized(pending) {
      val targets = pending.getOrPut(uri) { mutableListOf() }
      targets.add(Target(targetWidthPx, targetHeightPx, callback))
      if (targets.size > 1) return
    }

    val url = uri.toHttpUrlOrNull()
    if (url == null) {
      complete(uri, null)
      return
    }

    val request = Request.Builder().url(url).build()
    clientForRequest().newCall(request).enqueue(
      object : Callback {
        override fun onFailure(
          call: Call,
          e: IOException,
        ) {
          complete(uri, null)
        }

        override fun onResponse(
          call: Call,
          response: Response,
        ) {
          val bytes =
            try {
              response.use { if (it.isSuccessful) it.body?.bytes() else null }
            } catch (_: IOException) {
              null
            }
          complete(uri, bytes)
        }
      },
    )
  }

  private fun complete(
    uri: String,
    bytes: ByteArray?,
  ) {
    val targets = synchronized(pending) { pending.remove(uri) } ?: return
    if (bytes == null) {
      mainHandler.post { targets.forEach { it.callback(null) } }
      return
    }

    decodeExecutor.execute {
      for (group in targets.groupBy { it.width to it.height }.values) {
        val first = group.first()
        val decoded = decode(bytes, first.width, first.height)
        if (decoded == null) warnOnUnsupportedImage(bytes)
        // Static images can share pixels, but animations need independent playback state.
        group.forEachIndexed { index, target ->
          val drawable =
            when {
              decoded is BitmapDrawable -> decoded.bitmap.toDrawable(Resources.getSystem())
              index == 0 || decoded == null -> decoded
              else -> decode(bytes, target.width, target.height)
            }
          mainHandler.post { target.callback(drawable) }
        }
      }
    }
  }

  private fun decode(
    bytes: ByteArray,
    targetWidthPx: Int,
    targetHeightPx: Int,
  ): Drawable? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        val source = ImageDecoder.createSource(ByteBuffer.wrap(bytes))
        val drawable =
          ImageDecoder.decodeDrawable(source) { decoder, info, _ ->
            val scale =
              coverScale(
                info.size.width,
                info.size.height,
                targetWidthPx,
                targetHeightPx,
              )
            if (scale < 1f) {
              decoder.setTargetSize(
                max(1, (info.size.width * scale).roundToInt()),
                max(1, (info.size.height * scale).roundToInt()),
              )
            }
          }

        if (drawable is AnimatedImageDrawable) {
          drawable.repeatCount = AnimatedImageDrawable.REPEAT_INFINITE
          drawable.start()
        }

        return drawable
      } catch (e: Exception) {
        EnrichedLog.warn(TAG, "ImageDecoder failed, falling back to BitmapFactory", e)
      }
    }

    return try {
      decodeSampledBitmap(bytes, targetWidthPx, targetHeightPx)
    } catch (e: Exception) {
      Log.e(TAG, "Failed to decode image", e)
      null
    }
  }

  private fun decodeSampledBitmap(
    bytes: ByteArray,
    targetWidthPx: Int,
    targetHeightPx: Int,
  ): BitmapDrawable? {
    val options = BitmapFactory.Options()
    if (targetWidthPx > 0 && targetHeightPx > 0) {
      options.inJustDecodeBounds = true
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      val ratio = min(options.outWidth / targetWidthPx, options.outHeight / targetHeightPx)
      options.inSampleSize = Integer.highestOneBit(max(1, ratio))
      options.inJustDecodeBounds = false
    }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.toDrawable(Resources.getSystem())
  }

  private fun coverScale(
    imageWidth: Int,
    imageHeight: Int,
    targetWidth: Int,
    targetHeight: Int,
  ): Float {
    if (imageWidth <= 0 || imageHeight <= 0 || targetWidth <= 0 || targetHeight <= 0) {
      return 1f
    }

    return min(1f, max(targetWidth / imageWidth.toFloat(), targetHeight / imageHeight.toFloat()))
  }
}
