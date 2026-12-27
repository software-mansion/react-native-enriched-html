package com.swmansion.enriched.textinput.events

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.Event

class OnInputKeyPressEvent(
  surfaceId: Int,
  viewId: Int,
  private val key: String,
) : Event<OnInputKeyPressEvent>(surfaceId, viewId) {
  override fun getEventName(): String = EVENT_NAME

  override fun getEventData(): WritableMap {
    val eventData: WritableMap = Arguments.createMap()
    eventData.putString("key", key)

    return eventData
  }

  companion object {
    const val EVENT_NAME: String = "onInputKeyPress"
  }
}
