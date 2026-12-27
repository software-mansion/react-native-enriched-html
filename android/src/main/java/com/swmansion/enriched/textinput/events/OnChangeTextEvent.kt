package com.swmansion.enriched.textinput.events

import android.text.Editable
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.Event
import com.swmansion.enriched.common.EnrichedConstants

class OnChangeTextEvent(
  surfaceId: Int,
  viewId: Int,
  private val editable: Editable,
) : Event<OnChangeTextEvent>(surfaceId, viewId) {
  override fun getEventName(): String = EVENT_NAME

  override fun getEventData(): WritableMap {
    val eventData: WritableMap = Arguments.createMap()
    val text = editable.toString()
    val normalizedText = text.replace(Regex(EnrichedConstants.ZWS_STRING), "")
    eventData.putString("value", normalizedText)
    return eventData
  }

  companion object {
    const val EVENT_NAME: String = "onChangeText"
  }
}
