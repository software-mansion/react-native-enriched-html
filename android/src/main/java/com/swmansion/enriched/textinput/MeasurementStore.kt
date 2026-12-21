package com.swmansion.enriched.textinput

import android.content.Context
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.text.LineBreaker
import android.os.Build
import android.text.Spannable
import android.text.SpannableString
import android.text.StaticLayout
import android.text.TextPaint
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.views.text.ReactTypefaceUtils.applyStyles
import com.facebook.react.views.text.ReactTypefaceUtils.parseFontStyle
import com.facebook.react.views.text.ReactTypefaceUtils.parseFontWeight
import com.facebook.yoga.YogaMeasureMode
import com.facebook.yoga.YogaMeasureOutput
import com.swmansion.enriched.common.EnrichedLog
import com.swmansion.enriched.common.allowFontScalingFromProps
import com.swmansion.enriched.common.isInternalHtml
import com.swmansion.enriched.common.parser.EnrichedParser
import com.swmansion.enriched.common.pixelFromSpOrDp
import com.swmansion.enriched.common.setImagesContainerWidth
import com.swmansion.enriched.textinput.spans.EnrichedLineHeightSpan
import com.swmansion.enriched.textinput.styles.HtmlStyle
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.ceil

object MeasurementStore {
  data class PaintParams(
    val typeface: Typeface,
    val fontSize: Float,
    val useLocalePreferredLineHeight: Boolean,
  )

  data class MeasurementParams(
    val initialized: Boolean,
    val cachedWidth: Float,
    val cachedSize: Long,
    val spannable: CharSequence?,
    // Set only when the placeholder is shown, which is when there is no text
    val placeholder: CharSequence?,
    val paintParams: PaintParams,
    // In px, as given by Yoga's measure
    val maxTextHeight: Float? = null,
  )

  private val data = ConcurrentHashMap<Int, MeasurementParams>()

  fun store(
    id: Int,
    spannable: Spannable?,
    placeholder: CharSequence?,
    paint: TextPaint,
    useLocalePreferredLineHeight: Boolean,
  ): Boolean {
    val cachedWidth = data[id]?.cachedWidth ?: 0f
    val cachedSize = data[id]?.cachedSize ?: 0L
    val initialized = data[id]?.initialized ?: true
    val maxTextHeight = data[id]?.maxTextHeight

    val size = measure(cachedWidth, spannable, placeholder, paint, useLocalePreferredLineHeight)
    val paintParams = PaintParams(paint.typeface, paint.textSize, useLocalePreferredLineHeight)

    data[id] = MeasurementParams(initialized, cachedWidth, size, spannable, placeholder, paintParams, maxTextHeight)
    return cachedSize != size
  }

  fun release(id: Int) {
    data.remove(id)
  }

  fun getMaxTextHeight(id: Int): Float? = data[id]?.maxTextHeight

  private fun measure(
    maxWidth: Float,
    spannable: CharSequence?,
    placeholder: CharSequence?,
    paintParams: PaintParams,
  ): Long {
    val paint =
      TextPaint().apply {
        typeface = paintParams.typeface
        textSize = paintParams.fontSize
      }

    return measure(maxWidth, spannable, placeholder, paint, paintParams.useLocalePreferredLineHeight)
  }

  // The placeholder is drawn in place of the text and may take more lines than it, both have to fit
  private fun measure(
    maxWidth: Float,
    spannable: CharSequence?,
    placeholder: CharSequence?,
    paint: TextPaint,
    useLocalePreferredLineHeight: Boolean,
  ): Long {
    val textSize = measure(maxWidth, spannable, paint, useLocalePreferredLineHeight)
    if (placeholder.isNullOrEmpty()) return textSize

    val placeholderSize = measure(maxWidth, placeholder, paint, useLocalePreferredLineHeight)
    val isPlaceholderTaller = YogaMeasureOutput.getHeight(placeholderSize) > YogaMeasureOutput.getHeight(textSize)
    return if (isPlaceholderTaller) placeholderSize else textSize
  }

  private fun measure(
    maxWidth: Float,
    spannable: CharSequence?,
    paint: TextPaint,
    useLocalePreferredLineHeight: Boolean,
  ): Long {
    val text = spannable ?: ""
    val textLength = text.length

    // we need to update the image bounds, potentially clamping
    // the width to the available one
    text.setImagesContainerWidth(maxWidth.toInt())

    val builder =
      StaticLayout.Builder
        .obtain(text, 0, textLength, paint, maxWidth.toInt())
        .setIncludePad(true)
        .setLineSpacing(0f, 1f)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      builder.setBreakStrategy(LineBreaker.BREAK_STRATEGY_HIGH_QUALITY)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      builder.setUseLineSpacingFromFallbacks(true)
    }

    // EditText (targetSdk 35+) keeps empty lines as tall as lines with text, otherwise they're measured shorter than drawn
    if (useLocalePreferredLineHeight && Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      val minimumFontMetrics = Paint.FontMetrics()
      paint.getFontMetricsForLocale(minimumFontMetrics)
      builder.setMinimumFontMetrics(minimumFontMetrics)
    }

    val staticLayout = builder.build()
    val heightInSP = PixelUtil.toDIPFromPixel(staticLayout.height.toFloat())
    val widthInSP = PixelUtil.toDIPFromPixel(maxWidth)
    return YogaMeasureOutput.make(widthInSP, heightInSP)
  }

  // Returns either: Spannable parsed from HTML defaultValue, or plain text defaultValue, or "I" if no defaultValue
  private fun getInitialText(
    defaultView: EnrichedTextInputView,
    props: ReadableMap?,
  ): CharSequence {
    val defaultValue = props?.getString("defaultValue")

    // If there is no default value, assume text is one line, "I" is a good approximation of height
    if (defaultValue == null) return "I"

    val isHtml = isInternalHtml(defaultValue)
    if (!isHtml) return defaultValue

    try {
      val htmlStyle = HtmlStyle(defaultView, props.getMap("htmlStyle"))
      // Text color doesn't affect measurement
      val factory =
        EnrichedTextInputSpannableFactory(
          defaultView.context.assets,
          allowFontScalingFromProps(props),
          Color.BLACK,
        )
      val parsed = EnrichedParser.fromHtml(defaultValue, htmlStyle, factory)
      return parsed.trimEnd('\n')
    } catch (e: Exception) {
      EnrichedLog.warn("MeasurementStore", "Error parsing initial HTML text: ${e.message}")
      return defaultValue
    }
  }

  // The placeholder is shown when there is no text
  private fun getInitialPlaceholder(
    props: ReadableMap?,
    initialText: CharSequence,
  ): CharSequence? {
    val hasText = props?.getString("defaultValue") != null && initialText.isNotEmpty()
    if (hasText) return null

    return props?.getString("placeholder")
  }

  private fun getInitialFontSize(
    defaultView: EnrichedTextInputView,
    props: ReadableMap?,
  ): Float {
    val propsFontSize = props?.getDouble("fontSize")?.toFloat()
    if (propsFontSize == null || propsFontSize <= 0) return defaultView.textSize

    return ceil(pixelFromSpOrDp(propsFontSize, allowFontScalingFromProps(props)))
  }

  // Called when view measurements are not available in the store
  // Most likely first measurement, we can use defaultValue, as no native state is set yet
  private fun initialMeasure(
    context: Context,
    id: Int?,
    width: Float,
    props: ReadableMap?,
  ): Long {
    val defaultView = EnrichedTextInputView(context)
    val allowFontScaling = allowFontScalingFromProps(props)
    // mirrors the real view's state
    defaultView.allowFontScaling = allowFontScaling

    val rawText = getInitialText(defaultView, props)
    val placeholder = getInitialPlaceholder(props, rawText)
    val fontSize = getInitialFontSize(defaultView, props)
    val lineHeight = props?.getDouble("lineHeight")?.toFloat() ?: 0f

    val fontFamily = props?.getString("fontFamily")
    val fontStyle = parseFontStyle(props?.getString("fontStyle"))
    val fontWeight = parseFontWeight(props?.getString("fontWeight"))

    val text: CharSequence =
      if (lineHeight > 0f) {
        val spannable = SpannableString(rawText)
        spannable.setSpan(
          EnrichedLineHeightSpan(lineHeight, allowFontScaling),
          0,
          spannable.length,
          Spannable.SPAN_INCLUSIVE_INCLUSIVE,
        )
        spannable
      } else {
        rawText
      }

    val typeface = applyStyles(defaultView.typeface, fontStyle, fontWeight, fontFamily, context.assets)
    val paintParams = PaintParams(typeface, fontSize, defaultView.usesLocalePreferredLineHeight())
    val size = measure(width, text, placeholder, paintParams)

    if (id != null) {
      data[id] = MeasurementParams(true, width, size, text, placeholder, paintParams)
    }

    return size
  }

  private fun getMeasureById(
    context: Context,
    id: Int?,
    width: Float,
    props: ReadableMap?,
  ): Long {
    val id = id ?: return initialMeasure(context, id, width, props)
    val value = data[id] ?: return initialMeasure(context, id, width, props)

    // First measure has to be done using initialMeasure
    // That way it's free of any side effects and async initializations
    if (!value.initialized) return initialMeasure(context, id, width, props)

    if (width == value.cachedWidth) {
      return value.cachedSize
    }

    val paint =
      TextPaint().apply {
        typeface = value.paintParams.typeface
        textSize = value.paintParams.fontSize
      }

    val size = measure(width, value.spannable, value.placeholder, paint, value.paintParams.useLocalePreferredLineHeight)
    data[id] = MeasurementParams(true, width, size, value.spannable, value.placeholder, value.paintParams, value.maxTextHeight)
    return size
  }

  fun getMeasureById(
    context: Context,
    id: Int?,
    width: Float,
    height: Float,
    heightMode: YogaMeasureMode?,
    props: ReadableMap?,
  ): Long {
    val size = getMeasureById(context, id, width, props)

    if (id != null) {
      val maxTextHeight =
        when (heightMode) {
          YogaMeasureMode.AT_MOST -> height
          YogaMeasureMode.UNDEFINED -> Float.POSITIVE_INFINITY
          else -> null
        }
      // Atomic, so a concurrent store() from the UI thread isn't overwritten with stale text measurements
      data.computeIfPresent(id) { _, params -> params.copy(maxTextHeight = maxTextHeight) }
    }

    if (heightMode !== YogaMeasureMode.AT_MOST) {
      return size
    }

    val calculatedHeight = YogaMeasureOutput.getHeight(size)
    val atMostHeight = PixelUtil.toDIPFromPixel(height)
    val finalHeight = calculatedHeight.coerceAtMost(atMostHeight)
    return YogaMeasureOutput.make(YogaMeasureOutput.getWidth(size), finalHeight)
  }
}
