package com.swmansion.enriched.textinput

import android.text.Editable
import android.text.Spanned
import android.view.KeyEvent
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.swmansion.enriched.textinput.events.OnInputKeyPressEvent
import com.swmansion.enriched.textinput.spans.EnrichedSpans

// This class is based on the implementation from Facebook React Native to provide 'onKeyPress' API on android.
// Original source:
// https://github.com/facebook/react-native/blob/v0.83.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/views/textinput/ReactEditTextInputConnectionWrapper.kt
class EnrichedTextInputConnectionWrapper(
  target: InputConnection,
  private val reactContext: ReactContext,
  private val editText: EnrichedTextInputView,
  private val experimentalSynchronousEvents: Boolean,
) : InputConnectionWrapper(target, false) {
  private data class InlineSpanSnapshot(
    val style: String,
    val start: Int,
    val end: Int,
  )

  // Marks the composing text in the editable. It is inclusive at both ends, so it grows to cover
  // the text the IME puts in its place, and it moves with any edit the text watchers make during
  // the replacement, such as a shortcut removing its delimiters.
  private class ComposingRangeMarker

  private data class ComposingTextSnapshot(
    val marker: ComposingRangeMarker,
    val text: String,
    val inlineSpans: List<InlineSpanSnapshot>,
  )

  private var isBatchEdit = false
  private var key: String? = null

  override fun beginBatchEdit(): Boolean {
    isBatchEdit = true
    return super.beginBatchEdit()
  }

  override fun endBatchEdit(): Boolean {
    isBatchEdit = false
    key?.let { k ->
      dispatchKeyEvent(k)
      key = null
    }
    return super.endBatchEdit()
  }

  override fun setComposingText(
    text: CharSequence,
    newCursorPosition: Int,
  ): Boolean {
    val previousSelectionStart = editText.selectionStart
    val previousSelectionEnd = editText.selectionEnd
    val composingTextSnapshot = captureComposingText()

    val consumed = super.setComposingText(text, newCursorPosition)

    if (composingTextSnapshot != null) {
      restoreInlineSpans(composingTextSnapshot, consumed, previousSelectionStart, previousSelectionEnd)
    }

    val currentSelectionStart = editText.selectionStart
    val noPreviousSelection = previousSelectionStart == previousSelectionEnd
    val cursorDidNotMove = currentSelectionStart == previousSelectionStart
    val cursorMovedBackwardsOrAtBeginningOfInput =
      currentSelectionStart < previousSelectionStart || currentSelectionStart <= 0

    val inputKey =
      if (
        cursorMovedBackwardsOrAtBeginningOfInput || (!noPreviousSelection && cursorDidNotMove)
      ) {
        BACKSPACE_KEY_VALUE
      } else {
        editText.text?.get(currentSelectionStart - 1).toString()
      }

    dispatchKeyEventOrEnqueue(inputKey)
    return consumed
  }

  // Snapshots the inline styles carried by the text the IME is about to replace. Returns null
  // whenever there is nothing to preserve, which keeps plain typing down to a single span lookup.
  private fun captureComposingText(): ComposingTextSnapshot? {
    val editable = editText.text ?: return null
    val composingStart = BaseInputConnection.getComposingSpanStart(editable)
    val composingEnd = BaseInputConnection.getComposingSpanEnd(editable)
    if (composingStart < 0 || composingEnd <= composingStart) return null

    val inlineSpans = captureInlineSpans(editable, composingStart, composingEnd)
    if (inlineSpans.isEmpty()) return null

    val marker = ComposingRangeMarker()
    editable.setSpan(marker, composingStart, composingEnd, Spanned.SPAN_INCLUSIVE_INCLUSIVE)

    return ComposingTextSnapshot(
      marker = marker,
      text = editable.substring(composingStart, composingEnd),
      inlineSpans = inlineSpans,
    )
  }

  private fun captureInlineSpans(
    editable: Editable,
    composingStart: Int,
    composingEnd: Int,
  ): List<InlineSpanSnapshot> =
    EnrichedSpans.inlineSpans.flatMap { (style, config) ->
      editable.getSpans(composingStart, composingEnd, config.clazz).mapNotNull { span ->
        val start = editable.getSpanStart(span).coerceAtLeast(composingStart)
        val end = editable.getSpanEnd(span).coerceAtMost(composingEnd)

        if (start < end) {
          InlineSpanSnapshot(style, start - composingStart, end - composingStart)
        } else {
          null
        }
      }
    }

  private fun restoreInlineSpans(
    snapshot: ComposingTextSnapshot,
    consumed: Boolean,
    previousSelectionStart: Int,
    previousSelectionEnd: Int,
  ) {
    val editable = editText.text ?: return
    val currentComposingStart = editable.getSpanStart(snapshot.marker)
    val currentComposingEnd = editable.getSpanEnd(snapshot.marker)
    editable.removeSpan(snapshot.marker)
    if (!consumed || currentComposingStart < 0 || currentComposingStart >= currentComposingEnd) return

    val currentComposingText = editable.substring(currentComposingStart, currentComposingEnd)
    val commonPrefixLength = commonPrefixLength(snapshot.text, currentComposingText)
    val commonSuffixLength =
      commonSuffixLength(
        snapshot.text,
        currentComposingText,
        commonPrefixLength,
      )

    val stylesToRevalidate =
      stylesToRevalidate(snapshot, previousSelectionStart, previousSelectionEnd)

    for (inlineSpan in snapshot.inlineSpans) {
      restoreSnapshotIntersection(
        inlineSpan,
        oldRangeStart = 0,
        oldRangeEnd = commonPrefixLength,
        newRangeStart = 0,
        composingStart = currentComposingStart,
      )

      val previousSuffixStart = snapshot.text.length - commonSuffixLength
      val currentSuffixStart = currentComposingText.length - commonSuffixLength
      restoreSnapshotIntersection(
        inlineSpan,
        oldRangeStart = previousSuffixStart,
        oldRangeEnd = snapshot.text.length,
        newRangeStart = currentSuffixStart,
        composingStart = currentComposingStart,
      )
    }

    for (style in stylesToRevalidate) {
      editText.spanState?.setStart(style, editText.selection?.getInlineStyleStart(style))
    }
  }

  // The selection callback inside the replacement validated the caret styles before the spans
  // were restored, so a restored style can be missing from the toolbar. Returns the styles to
  // validate again once they are restored. Only when the caret moved: otherwise a style toggled
  // at the caret is still pending. And only the styles whose state still matches the caret:
  // a different value was set on purpose during the replacement, e.g. by a shortcut.
  private fun stylesToRevalidate(
    snapshot: ComposingTextSnapshot,
    previousSelectionStart: Int,
    previousSelectionEnd: Int,
  ): List<String> {
    val caretMoved =
      editText.selectionStart != previousSelectionStart ||
        editText.selectionEnd != previousSelectionEnd
    if (!caretMoved) return emptyList()

    val spanState = editText.spanState ?: return emptyList()
    val selection = editText.selection ?: return emptyList()
    return snapshot.inlineSpans
      .map { it.style }
      .distinct()
      .filter { style -> spanState.getStart(style) == selection.getInlineStyleStart(style) }
  }

  private fun restoreSnapshotIntersection(
    snapshot: InlineSpanSnapshot,
    oldRangeStart: Int,
    oldRangeEnd: Int,
    newRangeStart: Int,
    composingStart: Int,
  ) {
    val intersectionStart = snapshot.start.coerceAtLeast(oldRangeStart)
    val intersectionEnd = snapshot.end.coerceAtMost(oldRangeEnd)
    if (intersectionStart >= intersectionEnd) return

    val mappedStart = newRangeStart + intersectionStart - oldRangeStart
    val mappedEnd = newRangeStart + intersectionEnd - oldRangeStart
    editText.inlineStyles?.applyStyleOnRange(
      snapshot.style,
      composingStart + mappedStart,
      composingStart + mappedEnd,
    )
  }

  private fun commonPrefixLength(
    previousText: String,
    currentText: String,
  ): Int {
    val maximum = minOf(previousText.length, currentText.length)
    var length = 0
    while (length < maximum && previousText[length] == currentText[length]) {
      length++
    }
    // Do not end the prefix between the two halves of a surrogate pair.
    if (length > 0 && previousText[length - 1].isHighSurrogate()) {
      length--
    }
    return length
  }

  private fun commonSuffixLength(
    previousText: String,
    currentText: String,
    commonPrefixLength: Int,
  ): Int {
    val maximum =
      minOf(
        previousText.length - commonPrefixLength,
        currentText.length - commonPrefixLength,
      )
    var length = 0
    while (
      length < maximum &&
      previousText[previousText.lastIndex - length] == currentText[currentText.lastIndex - length]
    ) {
      length++
    }
    // Do not start the suffix between the two halves of a surrogate pair.
    if (length > 0 && previousText[previousText.length - length].isLowSurrogate()) {
      length--
    }
    return length
  }

  override fun commitText(
    text: CharSequence,
    newCursorPosition: Int,
  ): Boolean {
    var inputKey = text.toString()
    // Assume not a keyPress if length > 1 (or 2 if unicode)
    if (inputKey.length <= 2) {
      if (inputKey.isEmpty()) {
        inputKey = BACKSPACE_KEY_VALUE
      }
      dispatchKeyEventOrEnqueue(inputKey)
    }

    val previousSelectionStart = editText.selectionStart
    val previousSelectionEnd = editText.selectionEnd
    val composingTextSnapshot = captureComposingText()
    val consumed = super.commitText(text, newCursorPosition)
    if (composingTextSnapshot != null) {
      restoreInlineSpans(composingTextSnapshot, consumed, previousSelectionStart, previousSelectionEnd)
    }
    return consumed
  }

  override fun deleteSurroundingText(
    beforeLength: Int,
    afterLength: Int,
  ): Boolean {
    dispatchKeyEvent(BACKSPACE_KEY_VALUE)
    return super.deleteSurroundingText(beforeLength, afterLength)
  }

  // Called by SwiftKey when cursor at beginning of input when there is a delete
  // or when enter is pressed anywhere in the text. Whereas stock Android Keyboard calls
  // [InputConnection.deleteSurroundingText] & [InputConnection.commitText]
  // in each case, respectively.
  override fun sendKeyEvent(event: KeyEvent): Boolean {
    if (event.action == KeyEvent.ACTION_DOWN) {
      val isNumberKey = event.unicodeChar in 48..57
      when (event.keyCode) {
        KeyEvent.KEYCODE_DEL -> {
          dispatchKeyEvent(BACKSPACE_KEY_VALUE)
        }

        KeyEvent.KEYCODE_ENTER -> {
          dispatchKeyEvent(ENTER_KEY_VALUE)
        }

        else -> {
          if (isNumberKey) {
            dispatchKeyEvent(event.number.toString())
          }
        }
      }
    }
    return super.sendKeyEvent(event)
  }

  private fun dispatchKeyEventOrEnqueue(inputKey: String) {
    if (isBatchEdit) {
      key = inputKey
    } else {
      dispatchKeyEvent(inputKey)
    }
  }

  private fun dispatchKeyEvent(inputKey: String) {
    val resolvedKey = if (inputKey == NEWLINE_RAW_VALUE) ENTER_KEY_VALUE else inputKey
    val surfaceId = UIManagerHelper.getSurfaceId(editText)
    val eventDispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, editText.id)
    eventDispatcher?.dispatchEvent(
      OnInputKeyPressEvent(
        surfaceId = surfaceId,
        viewId = editText.id,
        key = resolvedKey,
        experimentalSynchronousEvents = experimentalSynchronousEvents,
      ),
    )
  }

  companion object {
    const val NEWLINE_RAW_VALUE: String = "\n"
    const val BACKSPACE_KEY_VALUE: String = "Backspace"
    const val ENTER_KEY_VALUE: String = "Enter"
  }
}
