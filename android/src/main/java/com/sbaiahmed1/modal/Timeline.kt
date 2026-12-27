package com.sbaiahmed1.modal

import com.facebook.react.bridge.Callback
import kotlin.math.floor

/** One of the two values that a play moves: the content or the backdrop. */
internal class Track {
  var value = 0.0
  var finished = true
    private set

  private var from = 0.0
  private var to = 0.0
  private var frames = DoubleArray(0)

  fun start(target: Double, easing: DoubleArray) {
    from = value
    to = target
    frames = easing
    finished = false
  }

  // The same arithmetic as the frame animation of React Native on iOS: the
  // easing comes as one value per frame, and the time picks a point between
  // two. The driver of React Native on Android only uses whole frames, which
  // repeats values on a screen faster than 60 Hz.
  fun advance(elapsedMs: Double) {
    if (finished) {
      return
    }
    val count = frames.size
    val position = elapsedMs / FRAME_MS
    val index = if (position <= 0) 0 else floor(position).toInt()
    if (count < 2 || index + 1 >= count) {
      val last = if (count > 0) frames[count - 1] else 1.0
      value = from + last * (to - from)
      finished = true
      return
    }
    val before = frames[index]
    val after = frames[index + 1]
    val eased = before + (after - before) * (position - index)
    value = from + eased * (to - from)
  }

  private companion object {
    // React Native samples an easing 60 times a second.
    const val FRAME_MS = 1000.0 / 60.0
  }
}

/** The entrance or the exit of one modal. */
internal class Timeline {
  val content = Track()
  val backdrop = Track()
  var active = false
  // Waiting for the view to be on screen, until this time.
  var waiting = false
  var waitUntilNanos = 0L
  // Whether an animated value has received the starting position.
  var armed = false
  var armAttempts = 0
  @Volatile var startNanos = 0L
  // What native code places the view with on every frame. Empty when React
  // Native's Animated places it.
  var program = Program.NONE
  // Whether the view took the place it starts from.
  var placed = false
  var placeAttempts = 0
  // The surface that the view is in, once the view is found.
  var surfaceId = NO_SURFACE
  var onEnd: Callback? = null
}
