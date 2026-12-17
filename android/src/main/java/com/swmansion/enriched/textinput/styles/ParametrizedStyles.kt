package com.swmansion.enriched.textinput.styles

import android.text.Editable
import android.text.Selection
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.Spanned
import com.swmansion.enriched.common.EnrichedConstants
import com.swmansion.enriched.common.EnrichedSpanFlags
import com.swmansion.enriched.common.fullyMatches
import com.swmansion.enriched.textinput.EnrichedTextInputView
import com.swmansion.enriched.textinput.spans.EnrichedInputImageSpan
import com.swmansion.enriched.textinput.spans.EnrichedInputLinkSpan
import com.swmansion.enriched.textinput.spans.EnrichedInputMentionSpan
import com.swmansion.enriched.textinput.spans.EnrichedSpans
import com.swmansion.enriched.textinput.utils.getSafeSpanBoundaries
import com.swmansion.enriched.textinput.utils.safelyRemoveZWS

class ParametrizedStyles(
  private val view: EnrichedTextInputView,
) {
  private var mentionStart: Int? = null
  private var mentionEnd: Int? = null
  private var isSettingLinkSpan = false

  var mentionIndicators: Array<String> = emptyArray<String>()
  var removeInvalidMentionContent = false

  fun <T> removeSpansForRange(
    spannable: Spannable,
    start: Int,
    end: Int,
    clazz: Class<T>,
  ): Boolean {
    val ssb = spannable as SpannableStringBuilder
    val spans = ssb.getSpans(start, end, clazz)
    if (spans.isEmpty()) return false

    ssb.safelyRemoveZWS(start, end)

    for (span in spans) {
      ssb.removeSpan(span)
    }

    return true
  }

  fun setLinkSpan(
    start: Int,
    end: Int,
    text: String,
    url: String,
  ) {
    isSettingLinkSpan = true

    val spannable = view.text as SpannableStringBuilder
    val spans = spannable.getSpans(start, end, EnrichedInputLinkSpan::class.java)
    for (span in spans) {
      spannable.removeSpan(span)
    }

    val isTextUnchanged =
      start != end && spannable.substring(start, end).replace(EnrichedConstants.ZWS_STRING, "") == text

    if (start == end) {
      spannable.insert(start, text)
    } else if (!isTextUnchanged) {
      spannable.replace(start, end, text)
    }

    val spanEnd = if (isTextUnchanged) end else start + text.length
    applyManualLinkSpan(spannable, start, spanEnd, url)
    view.selection?.validateStyles()
    isSettingLinkSpan = false
  }

  fun removeLinkSpans(
    start: Int,
    end: Int,
  ) {
    val spannable = view.text as SpannableStringBuilder
    val textLength = spannable.length
    val clampedStart = minOf(start, end).coerceIn(0, textLength)
    val clampedEnd = maxOf(start, end).coerceIn(0, textLength)

    val spans = spannable.getSpans(clampedStart, clampedEnd, EnrichedInputLinkSpan::class.java)
    for (span in spans) {
      spannable.removeSpan(span)
    }
    view.selection?.validateStyles()
  }

  fun afterTextChanged(
    s: Editable,
    startCursorPosition: Int,
    endCursorPosition: Int,
  ) {
    afterTextChangedManualLinks(startCursorPosition, endCursorPosition)
    afterTextChangedLinks(startCursorPosition, endCursorPosition)
    // the deletion re-runs this watcher on the final text with fresh positions
    if (removeInvalidMentionContent && removeInvalidMentions(s, startCursorPosition, endCursorPosition)) return
    detectActiveMention(s, startCursorPosition)
  }

  // insertedStart and insertedEnd is the text the edit inserted, if any
  fun removeInvalidMentions(
    s: Editable,
    insertedStart: Int = -1,
    insertedEnd: Int = -1,
  ): Boolean {
    var removed = false
    for (span in s.getSpans(0, s.length, EnrichedInputMentionSpan::class.java)) {
      val start = s.getSpanStart(span)
      val end = s.getSpanEnd(span)
      // the nested watcher pass may have removed it already
      if (start == -1) continue
      // a mention at the start of a paragraph style can cover the paragraph's
      // zero width space, which isn't part of its text
      val currentText = s.subSequence(start, end).toString().replace(EnrichedConstants.ZWS_STRING, "")
      if (currentText == span.getText()) continue

      s.removeSpan(span)
      // replacing exactly the mention's text leaves the span over the new
      // text; the mention is already gone, so the new text stays
      if (start >= insertedStart && end <= insertedEnd) continue

      // keep the paragraph's zero width space, or the paragraph style would be
      // removed with it
      var deleteStart = start
      while (deleteStart < end && s[deleteStart] == EnrichedConstants.ZWS) deleteStart++
      s.delete(deleteStart, end)
      removed = true
    }
    return removed
  }

  // Re-runs in-progress mention detection on a pure caret move (no text change),
  fun afterSelectionChangedMentions(
    start: Int,
    end: Int,
  ) {
    val s = view.text ?: return

    // A non-collapsed selection can't be editing a single mention.
    if (start != end) {
      view.mentionHandler?.endMention()
      return
    }

    detectActiveMention(s, end)
  }

  fun onStyleToggled(
    name: String,
    start: Int,
    end: Int,
  ) {
    // Run afterTextChangedLinks on the range affected by the style toggle to re-detect links.
    // For example, toggling a code block on and off will restore automatically detected links.
    val linkConfig = EnrichedSpans.getMergingConfigForStyle(EnrichedSpans.LINK, view.htmlStyle) ?: return
    if (name in linkConfig.blockingStyles || name in linkConfig.conflictingStyles) {
      afterTextChangedLinks(start, end)
    }
  }

  fun detectLinksInRange(
    spannable: Spannable,
    start: Int,
    end: Int,
  ) {
    val regex = view.linkRegex ?: return
    val textLength = spannable.length
    val safeStart = minOf(start, end).coerceIn(0, textLength)
    val safeEnd = maxOf(start, end).coerceIn(0, textLength)
    if (safeStart >= safeEnd) return

    val contextText = spannable.subSequence(safeStart, safeEnd).toString()

    val spans = spannable.getSpans(safeStart, safeEnd, EnrichedInputLinkSpan::class.java)
    for (span in spans) {
      if (span.getIsManual()) continue
      spannable.removeSpan(span)
    }

    // Words are split on any whitespace, no-break spaces (\p{Z}) included.
    val wordsRegex = Regex("[^\\s\\p{Z}]+")
    for (wordMatch in wordsRegex.findAll(contextText)) {
      var word = wordMatch.value
      var wordStart = wordMatch.range.first

      // Do not include zero-width space in link detection
      if (word.startsWith(EnrichedConstants.ZWS_STRING)) {
        word = word.substring(1)
        wordStart += 1
      }

      // A word is an automatic link only when the whole word matches the regex
      if (!regex.fullyMatches(word)) continue

      val (safeStart, safeEnd) =
        spannable.getSafeSpanBoundaries(start + wordStart, start + wordStart + word.length)

      // Words with inline code, a code block or a mention in them are never links
      if (hasLinkBlockingStyle(spannable, safeStart, safeEnd)) continue

      // Do not overwrite a manual link span with an auto-detected one
      val overlappingManual =
        spannable
          .getSpans(safeStart, safeEnd, EnrichedInputLinkSpan::class.java)
          .any { it.getIsManual() }
      if (overlappingManual) continue

      val span = EnrichedInputLinkSpan(word, view.htmlStyle)
      spannable.setSpan(
        span,
        safeStart,
        safeEnd,
        EnrichedSpanFlags.forSpan(span),
      )
    }
  }

  private fun hasLinkBlockingStyle(
    spannable: Spannable,
    start: Int,
    end: Int,
  ): Boolean {
    val blockingStyles =
      EnrichedSpans.getMergingConfigForStyle(EnrichedSpans.LINK, view.htmlStyle)?.blockingStyles ?: return false
    return blockingStyles.any { style ->
      val clazz = EnrichedSpans.allSpans[style]?.clazz ?: return@any false
      // check for a real overlap
      spannable.getSpans(start, end, clazz).any {
        spannable.getSpanStart(it) < end && spannable.getSpanEnd(it) > start
      }
    }
  }

  private fun getWordAtIndex(
    s: CharSequence,
    index: Int,
  ): TextRange? {
    if (index < 0) return null

    var start = index
    var end = index

    while (start > 0 && !Character.isWhitespace(s[start - 1])) {
      start--
    }

    while (end < s.length && !Character.isWhitespace(s[end])) {
      end++
    }

    val result = s.subSequence(start, end).toString()

    return TextRange(result, start, end)
  }

  // After editing text we want to automatically detect links in the affected range
  // Affected range is range + previous word + next word
  private fun getLinksAffectedRange(
    s: CharSequence,
    start: Int,
    end: Int,
  ): IntRange {
    var actualStart = start
    var actualEnd = end

    // Expand backward to find the start of the first affected word
    while (actualStart > 0 && !Character.isWhitespace(s[actualStart - 1])) {
      actualStart--
    }

    // Expand forward to find the end of the last affected word
    while (actualEnd < s.length && !Character.isWhitespace(s[actualEnd])) {
      actualEnd++
    }

    return actualStart..actualEnd
  }

  private fun canLinkBeApplied(): Boolean {
    val mergingConfig = EnrichedSpans.getMergingConfigForStyle(EnrichedSpans.LINK, view.htmlStyle) ?: return true
    val conflictingStyles = mergingConfig.conflictingStyles
    val blockingStyles = mergingConfig.blockingStyles

    for (style in blockingStyles) {
      if (view.spanState?.getStart(style) != null) return false
    }

    for (style in conflictingStyles) {
      if (view.spanState?.getStart(style) != null) return false
    }

    return true
  }

  private fun afterTextChangedManualLinks(
    editStart: Int,
    editEnd: Int,
  ) {
    if (isSettingLinkSpan) return
    val spannable = view.text as? Spannable ?: return
    if (spannable.subSequence(editStart, editEnd).none { it == '\n' || it == '\r' }) return

    spannable
      .getSpans(editStart, editEnd, EnrichedInputLinkSpan::class.java)
      .filter { it.getIsManual() }
      .forEach { splitManualLinkOnNewlines(spannable, it) }
  }

  private fun splitManualLinkOnNewlines(
    spannable: Spannable,
    span: EnrichedInputLinkSpan,
  ) {
    val start = spannable.getSpanStart(span)
    val end = spannable.getSpanEnd(span)
    val url = span.getUrl()
    spannable.removeSpan(span)

    var runStart = start
    for (i in start..end) {
      if (i == end || spannable[i] == '\n' || spannable[i] == '\r') {
        if (runStart < i) applyManualLinkSpan(spannable, runStart, i, url)
        runStart = i + 1
      }
    }
  }

  private fun applyManualLinkSpan(
    spannable: Spannable,
    start: Int,
    end: Int,
    url: String,
  ) {
    val (safeStart, safeEnd) = spannable.getSafeSpanBoundaries(start, end)
    val span = EnrichedInputLinkSpan(url, view.htmlStyle, true)
    spannable.setSpan(
      span,
      safeStart,
      safeEnd,
      EnrichedSpanFlags.forSpan(span),
    )
  }

  private fun afterTextChangedLinks(
    editStart: Int,
    editEnd: Int,
  ) {
    // Do not detect link if it's applied manually
    if (isSettingLinkSpan || !canLinkBeApplied()) return
    val spannable = view.text as? Spannable ?: return

    val affectedRange = getLinksAffectedRange(spannable, editStart, editEnd)
    detectLinksInRange(spannable, affectedRange.first, affectedRange.last)
  }

  private fun detectActiveMention(
    s: CharSequence,
    endCursorPosition: Int,
  ) {
    val mentionHandler = view.mentionHandler ?: return
    val currentWord = getWordAtIndex(s, endCursorPosition) ?: return
    val spannable = view.text as Spannable

    val indicatorsPattern = mentionIndicators.joinToString("|") { Regex.escape(it) }
    val mentionIndicatorRegex = Regex("^($indicatorsPattern)")
    val mentionRegex = Regex("^($indicatorsPattern)\\S*")

    var indicator: String
    var finalStart: Int
    val finalEnd = currentWord.end

    // No mention in the current word, check previous one
    if (!mentionRegex.matches(currentWord.text)) {
      val previousWord = getWordAtIndex(spannable, currentWord.start - 1)

      // No previous word -> no mention to be detected
      if (previousWord == null) {
        mentionStart = null
        mentionEnd = null
        mentionHandler.endMention()
        return
      }

      // Previous word is not a mention -> end mention
      if (!mentionRegex.matches(previousWord.text)) {
        mentionStart = null
        mentionEnd = null
        mentionHandler.endMention()
        return
      }

      // Previous word is a mention -> use it
      finalStart = previousWord.start
      indicator = mentionIndicatorRegex.find(previousWord.text)?.value ?: ""
    } else {
      // Current word is a mention -> use it
      finalStart = currentWord.start
      indicator = mentionIndicatorRegex.find(currentWord.text)?.value ?: ""
    }

    mentionStart = finalStart
    mentionEnd = finalEnd

    // Mirror iOS conflicting-styles behaviour: check the full candidate range for
    // a finalized mention span. If the span's stored text still matches what is in
    // the buffer the mention is intact — block the event (covers HTML-loaded
    // mentions and typing adjacent to a freshly-selected mention).
    // If the span is stale (user edited inside it), remove it and record mentionStart
    // so setMentionSpan can replace text correctly when the user picks a new mention.
    val rangeSpans = spannable.getSpans(finalStart, finalEnd, EnrichedInputMentionSpan::class.java)
    for (span in rangeSpans) {
      val spanStart = spannable.getSpanStart(span)
      val spanEnd = spannable.getSpanEnd(span)
      val currentSpanText = spannable.subSequence(spanStart, spanEnd).toString()
      if (currentSpanText == span.getText()) {
        mentionStart = null
        mentionEnd = null
        mentionHandler.endMention()
        return
      }
      spannable.removeSpan(span)
      mentionStart = spanStart
      mentionEnd = spanEnd
    }

    // Extract text without indicator
    val text = spannable.subSequence(finalStart, finalEnd).toString().replaceFirst(indicator, "")

    mentionHandler.onMention(indicator, text)
  }

  fun setImageSpan(
    src: String,
    width: Float,
    height: Float,
  ) {
    if (view.selection == null) return
    val spannable = view.text as SpannableStringBuilder
    val (start, originalEnd) = view.selection.getInlineSelection()

    if (start == originalEnd) {
      spannable.insert(start, EnrichedConstants.ORC_STRING)
    } else {
      val spans = spannable.getSpans(start, originalEnd, EnrichedInputImageSpan::class.java)
      for (s in spans) {
        spannable.removeSpan(s)
      }

      spannable.replace(start, originalEnd, EnrichedConstants.ORC_STRING)
    }

    val (imageStart, imageEnd) = spannable.getSafeSpanBoundaries(start, start + 1)
    val span = EnrichedInputImageSpan.createEnrichedImageSpan(src, width.toInt(), height.toInt(), view.currentTextColor)
    span.observeAsyncDrawableLoaded(view.text)

    spannable.setSpan(span, imageStart, imageEnd, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
  }

  fun startMention(indicator: String) {
    val selection = view.selection ?: return

    val spannable = view.text as SpannableStringBuilder
    val (start, end) = selection.getInlineSelection()

    if (start == end) {
      spannable.insert(start, indicator)
    } else {
      spannable.replace(start, end, indicator)
    }
  }

  fun setMentionSpan(
    indicator: String,
    text: String,
    attributes: Map<String, String>,
  ) {
    val selection = view.selection ?: return

    val spannable = view.text as SpannableStringBuilder
    val (selectionStart, selectionEnd) = selection.getInlineSelection()
    val spans = spannable.getSpans(selectionStart, selectionEnd, EnrichedInputMentionSpan::class.java)

    for (span in spans) {
      spannable.removeSpan(span)
    }

    val start = mentionStart ?: selectionStart
    val end = mentionEnd ?: selectionEnd

    view.runAsATransaction {
      spannable.replace(start, end, text)

      val span = EnrichedInputMentionSpan(text, indicator, attributes, view.htmlStyle)
      val spanEnd = start + text.length
      val (safeStart, safeEnd) = spannable.getSafeSpanBoundaries(start, spanEnd)
      spannable.setSpan(span, safeStart, safeEnd, EnrichedSpanFlags.forSpan(span))

      val hasSpaceAtTheEnd = spannable.length > safeEnd && spannable[safeEnd] == ' '
      if (!hasSpaceAtTheEnd) {
        spannable.insert(safeEnd, " ")
      }
      Selection.setSelection(spannable, (safeEnd + 1).coerceAtMost(spannable.length))
    }

    view.mentionHandler?.reset()
    view.selection.validateStyles()
    mentionStart = null
    mentionEnd = null
  }

  fun getStyleRange(): Pair<Int, Int> = view.selection?.getInlineSelection() ?: Pair(0, 0)

  fun removeStyle(
    name: String,
    start: Int,
    end: Int,
  ): Boolean {
    val config = EnrichedSpans.parametrizedStyles[name] ?: return false
    val spannable = view.text as Spannable
    return removeSpansForRange(spannable, start, end, config.clazz)
  }

  companion object {
    data class TextRange(
      val text: String,
      val start: Int,
      val end: Int,
    )
  }
}
