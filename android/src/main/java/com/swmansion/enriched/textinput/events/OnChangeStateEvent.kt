package com.swmansion.enriched.textinput.events

import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.Event

class OnChangeStateEvent(
  surfaceId: Int,
  viewId: Int,
  private val state: WritableMap,
) : Event<OnChangeStateEvent>(surfaceId, viewId) {
  override fun getEventName(): String = EVENT_NAME

  override fun getEventData(): WritableMap = state

  companion object {
    const val EVENT_NAME: String = "onChangeState"
  }
}
