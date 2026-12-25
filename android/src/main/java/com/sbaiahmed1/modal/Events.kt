package com.sbaiahmed1.modal

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.RCTModernEventEmitter

/**
 * An event that only React Native's Animated reads, on the UI thread. It does
 * not go to JavaScript, nor to anything else that listens to every event:
 * [ignored] holds those receivers.
 */
internal abstract class AnimatedEvent<T : Event<T>>(
  viewTag: Int,
  private val ignored: Set<RCTModernEventEmitter>,
) : Event<T>(0, viewTag) {
  /** Whether an animated value received the event. */
  var consumed = false
    private set

  override fun canCoalesce(): Boolean = false

  override fun dispatchModern(rctEventEmitter: RCTModernEventEmitter) {
    if (rctEventEmitter !in ignored) {
      consumed = true
      super.dispatchModern(rctEventEmitter)
    }
  }
}

/** Where a swipe has put the content, and how much of the backdrop shows. */
internal class SwipeEvent(
  viewTag: Int,
  private val offset: Double,
  private val shown: Double,
  ignored: Set<RCTModernEventEmitter>,
) : AnimatedEvent<SwipeEvent>(viewTag, ignored) {
  // JavaScript attaches to "onSbaiahmedModalSwipe": Animated turns the "on"
  // into "top".
  override fun getEventName(): String = "topSbaiahmedModalSwipe"

  // Every receiver consumes its own map.
  override fun getEventData(): WritableMap =
    Arguments.createMap().apply {
      putDouble("offset", offset)
      putDouble("shown", shown)
    }
}

/** How far the entrance or the exit of a modal is. */
internal class ProgressEvent(
  viewTag: Int,
  private val progress: Double,
  private val backdrop: Double,
  ignored: Set<RCTModernEventEmitter>,
) : AnimatedEvent<ProgressEvent>(viewTag, ignored) {
  override fun getEventName(): String = "topSbaiahmedModalProgress"

  override fun getEventData(): WritableMap =
    Arguments.createMap().apply {
      putDouble("progress", progress)
      putDouble("backdrop", backdrop)
      putDouble("sync", 0.0)
    }
}

/**
 * Finds the receivers that get every event, such as the one that sends
 * events to JavaScript. No animated value listens to this event, so whatever
 * receives it is not an animated value.
 */
internal class ProbeEvent : Event<ProbeEvent>(0, -1) {
  val seen = HashSet<RCTModernEventEmitter>()

  override fun getEventName(): String = "topSbaiahmedModalNone"

  override fun canCoalesce(): Boolean = false

  override fun dispatchModern(rctEventEmitter: RCTModernEventEmitter) {
    seen.add(rctEventEmitter)
  }
}
