package com.swmansion.enriched.textinput

import android.os.Build
import android.view.KeyEvent
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.inputmethod.TextAttribute
import androidx.annotation.RequiresApi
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

  // Some keyboards may use the three-argument setComposingText method, so we just forward it back to our logic.
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  override fun setComposingText(
    text: CharSequence,
    newCursorPosition: Int,
    textAttribute: TextAttribute?,
  ): Boolean = setComposingText(text, newCursorPosition)

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  override fun commitText(
    text: CharSequence,
    newCursorPosition: Int,
    textAttribute: TextAttribute?,
  ): Boolean = commitText(text, newCursorPosition)

  override fun setComposingText(
    text: CharSequence,
    newCursorPosition: Int,
  ): Boolean {
    val previousSelectionStart = editText.selectionStart
    val previousSelectionEnd = editText.selectionEnd

    val consumed = preservingInlineStyles(text) { super.setComposingText(text, newCursorPosition) }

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
    return preservingInlineStyles(text) { super.commitText(text, newCursorPosition) }
  }

  // Keep inline styles on the unchanged part of the composing word when the keyboard replaces it
  private inline fun preservingInlineStyles(
    text: CharSequence,
    replace: () -> Boolean,
  ): Boolean {
    val editable = editText.text ?: return replace()
    val start = BaseInputConnection.getComposingSpanStart(editable)
    val end = BaseInputConnection.getComposingSpanEnd(editable)
    if (start < 0 || end <= start) return replace()

    val spans =
      EnrichedSpans.inlineSpans.flatMap { (style, config) ->
        editable.getSpans(start, end, config.clazz).map {
          Triple(style, maxOf(editable.getSpanStart(it), start), minOf(editable.getSpanEnd(it), end))
        }
      }
    if (spans.isEmpty()) return replace()

    val oldText = editable.substring(start, end)
    val newText = text.toString()
    val expectedLength = editable.length - oldText.length + newText.length
    val selectionStart = editText.selectionStart
    val selectionEnd = editText.selectionEnd

    // We perform the composing text replacement, potentially dropping the styles
    if (!replace()) return false

    val newEnd = start + newText.length
    // Some text watcher modified the text during the replacement, e.g. ShortcutsHandler - we leave it
    if (editable.length != expectedLength || editable.substring(start, newEnd) != newText) return true

    // We keep inline styles in the common prefix/suffix
    val prefix = oldText.commonPrefixWith(newText).length
    val suffix = minOf(oldText.commonSuffixWith(newText).length, minOf(oldText.length, newText.length) - prefix)
    val shift = newText.length - oldText.length
    for ((style, spanStart, spanEnd) in spans) {
      val prefixEnd = minOf(spanEnd, start + prefix)
      if (spanStart < prefixEnd) editText.inlineStyles?.applyStyleOnRange(style, spanStart, prefixEnd)
      val suffixStart = maxOf(spanStart, end - suffix) + shift
      if (suffixStart < spanEnd + shift) editText.inlineStyles?.applyStyleOnRange(style, suffixStart, spanEnd + shift)
    }

    if (editText.selectionStart != selectionStart || editText.selectionEnd != selectionEnd) {
      editText.selection?.validateStyles()
    }
    return true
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
