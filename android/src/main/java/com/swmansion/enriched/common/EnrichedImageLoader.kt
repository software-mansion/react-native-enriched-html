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
import com.facebook.common.memory.PooledByteBuffer
import com.facebook.common.references.CloseableReference
import com.facebook.datasource.BaseDataSubscriber
import com.facebook.datasource.DataSource
import com.facebook.drawee.backends.pipeline.Fresco
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Fresco shares downloads by URI. Spans of the same size also share the initial decode. */
object EnrichedImageLoader {
  private const val TAG = "EnrichedImageLoader"
  private const val FETCH_TIMEOUT_MS = 30_000L

  private val mainHandler = Handler(Looper.getMainLooper())
  private val pipeline by lazy { InlineImagePipeline(Fresco.getImagePipeline()) }

  private val decodeExecutor =
    Executors.newFixedThreadPool(2) { runnable ->
      Thread(runnable, TAG).apply { isDaemon = true }
    }

  private val pending = HashMap<String, MutableList<(Drawable?) -> Unit>>()

  /**
   * Loads and decodes [uri], downsampling the image so that it is no larger than needed to cover
   * [targetWidthPx] x [targetHeightPx]. [callback] is always invoked on the main thread and
   * receives null when the image could not be loaded.
   */
  fun load(
    uri: String,
    targetWidthPx: Int,
    targetHeightPx: Int,
    callback: (Drawable?) -> Unit,
  ) {
    val key = "$uri|${targetWidthPx}x$targetHeightPx"

    val requestWaiters =
      synchronized(pending) {
        val waiters = pending[key]
        if (waiters != null) {
          waiters.add(callback)
          return
        }
        mutableListOf(callback).also { pending[key] = it }
      }

    fetch(uri) { bytes -> onFetched(key, requestWaiters, targetWidthPx, targetHeightPx, bytes) }
  }

  private fun fetch(
    uri: String,
    onBytes: (ByteArray?) -> Unit,
  ) {
    if (!Fresco.hasBeenInitialized()) {
      Log.e(TAG, "Fresco is not initialised, cannot load: $uri")
      onBytes(null)
      return
    }

    val source = pipeline.fetch(uri)
    val completed = AtomicBoolean()
    val timeout =
      Runnable {
        if (!source.isFinished && completed.compareAndSet(false, true)) {
          source.close()
          onBytes(null)
        }
      }

    fun claimCompletion(): Boolean {
      if (!completed.compareAndSet(false, true)) return false
      mainHandler.removeCallbacks(timeout)
      return true
    }

    mainHandler.postDelayed(timeout, FETCH_TIMEOUT_MS)
    source.subscribe(
      object : BaseDataSubscriber<CloseableReference<PooledByteBuffer>>() {
        override fun onNewResultImpl(dataSource: DataSource<CloseableReference<PooledByteBuffer>>) {
          if (!dataSource.isFinished || !claimCompletion()) return

          val reference = dataSource.result
          decodeExecutor.execute {
            val bytes =
              try {
                reference?.get()?.let { buffer ->
                  ByteArray(buffer.size()).also { buffer.read(0, it, 0, it.size) }
                }
              } finally {
                CloseableReference.closeSafely(reference)
              }
            onBytes(bytes)
          }
        }

        override fun onFailureImpl(dataSource: DataSource<CloseableReference<PooledByteBuffer>>) {
          if (!claimCompletion()) return
          Log.e(TAG, "Failed to load: $uri", dataSource.failureCause)
          onBytes(null)
        }

        override fun onCancellation(dataSource: DataSource<CloseableReference<PooledByteBuffer>>) {
          if (claimCompletion()) onBytes(null)
        }
      },
      Runnable::run,
    )
  }

  private fun onFetched(
    key: String,
    requestWaiters: List<(Drawable?) -> Unit>,
    targetWidthPx: Int,
    targetHeightPx: Int,
    bytes: ByteArray?,
  ) {
    val decoded = bytes?.let { decode(it, targetWidthPx, targetHeightPx) }
    val waiters =
      synchronized(pending) {
        if (pending[key] !== requestWaiters) return
        pending.remove(key)
      } ?: return

    if (bytes == null || decoded == null) {
      runOnMain { waiters.forEach { it(null) } }
      return
    }

    if (decoded is BitmapDrawable) {
      runOnMain { waiters.forEach { it(decoded.bitmap.toDrawable(Resources.getSystem())) } }
      return
    }

    // Each animated drawable needs its own playback state.
    waiters.forEachIndexed { index, callback ->
      val drawable = if (index == 0) decoded else decode(bytes, targetWidthPx, targetHeightPx)
      runOnMain { callback(drawable) }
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
        Log.w(TAG, "ImageDecoder failed, falling back to BitmapFactory", e)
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

  private fun runOnMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) {
      block()
    } else {
      mainHandler.post(block)
    }
  }
}
