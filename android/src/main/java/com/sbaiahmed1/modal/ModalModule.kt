package com.sbaiahmed1.modal

import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.RootView
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.EventDispatcher
import com.facebook.react.uimanager.events.EventDispatcherListener
import com.facebook.react.uimanager.events.RCTModernEventEmitter
import com.facebook.react.uimanager.events.TouchEvent
import com.facebook.react.uimanager.events.TouchEventType
import kotlin.math.abs
import kotlin.math.max

/**
 * The native side of the modal. It plays the entrance and the exit, and
 * follows a swipe, on the UI thread. It works out where the content is on
 * every frame and sets that on the view, and it writes to the animated values
 * of the modal through events that only React Native's Animated reads.
 *
 * For a swipe it watches the touch events that React Native sends to
 * JavaScript and takes none of them: JavaScript still decides who gets the
 * touch.
 */
class ModalModule(reactContext: ReactApplicationContext) :
  NativeSbaiahmedModalSpec(reactContext), EventDispatcherListener {

  private class Follow(
    val viewTag: Int,
    val direction: Int,
    val x0: Double,
    val y0: Double,
    val width: Double,
    val height: Double,
  ) {
    var moved = false
    var offset = 0.0
    var shown = 1.0
    // Whether the touch that is followed is over. JavaScript can ask for the
    // end of it later, after another touch has begun: that one is not
    // followed from where this one started.
    var over = false
    // The surface that the view is in, once the view is found.
    var surfaceId = NO_SURFACE
  }

  // UI thread only.
  private var dispatcher: EventDispatcher? = null
  // The receivers that get every event: the swipe and progress events skip
  // them.
  private var ignored: Set<RCTModernEventEmitter> = emptySet()
  private var ticking = false
  private var probeFrames = 0

  private val lock = Any()

  // Guarded by lock.
  private val timelines = HashMap<Int, Timeline>()
  // Whether one finger, and only one, has been down since the touch began.
  private var single = false
  private var downTime = 0L
  // Where the finger is, in the coordinates JavaScript gets as pageX, pageY.
  private var pageX = 0.0
  private var pageY = 0.0
  private var follow: Follow? = null

  private val frameCallback = Choreographer.FrameCallback { frameTimeNanos -> step(frameTimeNanos) }

  // UI thread.
  private fun listen(): EventDispatcher? {
    dispatcher?.let { return it }
    val found =
      UIManagerHelper.getEventDispatcher(reactApplicationContext, UIManagerType.FABRIC)
        ?: return null
    found.addListener(this)
    dispatcher = found
    return found
  }

  // UI thread. Something else may have begun to listen to every event since
  // the last time.
  private fun findIgnored(found: EventDispatcher) {
    val probe = ProbeEvent()
    found.dispatchEvent(probe)
    ignored = probe.seen
  }

  // Pose

  // UI thread. Sets the opacity and the transform of a view, the way React
  // Native's own animations do. With `check`, it returns whether the view
  // shows what was set.
  private fun write(viewTag: Int, program: Program, progress: Double, check: Boolean): Boolean {
    if (program.isEmpty) {
      return false
    }
    val manager =
      UIManagerHelper.getUIManager(reactApplicationContext, UIManagerType.FABRIC) ?: return false
    // React Native keeps a write to a view that does not exist for later.
    val view =
      try {
        manager.resolveView(viewTag)
      } catch (error: Throwable) {
        null
      } ?: return false
    val expected = program.opacityAt(progress).coerceIn(0.0, 1.0)
    if (check) {
      // JavaScript has already rendered the view where the play starts, so
      // that pose proves nothing. A value the view does not have shows
      // whether native code can set one. It is replaced below before
      // anything is drawn.
      val probe = if (expected < 0.5) expected + 0.25 else expected - 0.25
      manager.synchronouslyUpdateViewOnUIThread(viewTag, JavaOnlyMap.of("opacity", probe))
      if (abs(view.alpha - probe) > 0.01) {
        return false
      }
    }
    manager.synchronouslyUpdateViewOnUIThread(viewTag, program.poseAt(progress))
    return !check || abs(view.alpha.coerceIn(0f, 1f) - expected) < 0.01
  }

  override fun pose(viewTag: Double, program: ReadableArray, progress: Double) {
    val tag = viewTag.toInt()
    val parsed = Program.parse(program)
    UiThreadUtil.runOnUiThread {
      val playing = synchronized(lock) { timelines[tag]?.takeIf { it.active } }
      if (playing == null) {
        write(tag, parsed, progress, false)
      } else if (!playing.program.isEmpty && !parsed.isEmpty) {
        // A play that is running decides where the content is. It goes on
        // with this program, from where it is: the owner changed its style,
        // or the window changed its size, while the content was moving.
        playing.program = parsed
        if (playing.placed) {
          write(tag, parsed, playing.content.value, false)
        }
      }
    }
  }

  // Entrance and exit

  // UI thread. The surface that a view is in, for the events about it.
  private fun surfaceOf(viewTag: Int): Int {
    if (viewTag < 0) {
      return NO_SURFACE
    }
    val manager =
      UIManagerHelper.getUIManager(reactApplicationContext, UIManagerType.FABRIC)
        ?: return NO_SURFACE
    val view =
      try {
        manager.resolveView(viewTag)
      } catch (error: Throwable) {
        null
      } ?: return NO_SURFACE
    val surface = UIManagerHelper.getSurfaceId(view)
    return if (surface == -1) NO_SURFACE else surface
  }

  // UI thread. Returns whether an animated value received the event.
  private fun sendProgress(
    surfaceId: Int,
    viewTag: Int,
    progress: Double,
    backdrop: Double,
  ): Boolean {
    val found = dispatcher ?: return false
    val event = ProgressEvent(surfaceId, viewTag, progress, backdrop, ignored)
    found.dispatchEvent(event)
    return event.consumed
  }

  private fun startTicking() {
    if (!ticking) {
      ticking = true
      Choreographer.getInstance().postFrameCallback(frameCallback)
    }
  }

  private fun finish(timeline: Timeline, result: Int) {
    val onEnd: Callback?
    synchronized(lock) {
      timeline.active = false
      onEnd = timeline.onEnd
      timeline.onEnd = null
    }
    onEnd?.invoke(result.toDouble())
  }

  private fun isOnScreen(viewTag: Int): Boolean {
    val view =
      try {
        UIManagerHelper.getUIManager(reactApplicationContext, UIManagerType.FABRIC)
          ?.resolveView(viewTag)
      } catch (error: Throwable) {
        null
      }
    return view != null &&
      view.isAttachedToWindow &&
      view.isShown &&
      view.width > 0 &&
      fillsItsRoot(view)
  }

  // A native modal first lays its content out for the size it expects its
  // window to have, and again once it knows the real size. An entrance that
  // began in between would show the content jump.
  private fun fillsItsRoot(view: View): Boolean {
    var child: View = view
    var parent = child.parent
    while (parent is ViewGroup) {
      if (parent is RootView) {
        return child.width == parent.width && child.height == parent.height
      }
      child = parent
      parent = child.parent
    }
    return true
  }

  private fun step(frameTimeNanos: Long) {
    ticking = false
    var busy = false

    if (probeFrames > 0) {
      probeFrames -= 1
      busy = true
      // One value that arrives is enough.
      if (sendProgress(NO_SURFACE, -1, 1.0, 0.0)) {
        probeFrames = 0
      }
    }

    val current = synchronized(lock) { timelines.toMap() }
    for ((viewTag, timeline) in current) {
      if (!timeline.active) {
        continue
      }
      busy = true

      if (timeline.waiting) {
        if (frameTimeNanos < timeline.waitUntilNanos && !isOnScreen(viewTag)) {
          continue
        }
        timeline.waiting = false
      }

      val posed = !timeline.program.isEmpty
      if (posed && !timeline.placed) {
        // The content takes the place it starts from before anything moves.
        if (write(viewTag, timeline.program, timeline.content.value, true)) {
          timeline.placed = true
        } else {
          if (++timeline.placeAttempts >= ARM_FRAMES) {
            finish(timeline, RESULT_UNWRITTEN)
          }
          continue
        }
      }

      if (timeline.surfaceId == NO_SURFACE) {
        timeline.surfaceId = surfaceOf(viewTag)
      }
      if (!timeline.armed) {
        // The starting position, until an animated value takes it.
        if (
          sendProgress(
            timeline.surfaceId,
            viewTag,
            timeline.content.value,
            timeline.backdrop.value,
          )
        ) {
          timeline.armed = true
          timeline.startNanos = frameTimeNanos
        } else if (++timeline.armAttempts >= ARM_FRAMES) {
          finish(timeline, RESULT_UNDELIVERED)
        }
        continue
      }

      val elapsedMs = (frameTimeNanos - timeline.startNanos) / 1_000_000.0
      timeline.content.advance(elapsedMs)
      timeline.backdrop.advance(elapsedMs)
      if (posed) {
        write(viewTag, timeline.program, timeline.content.value, false)
      }
      sendProgress(timeline.surfaceId, viewTag, timeline.content.value, timeline.backdrop.value)
      if (timeline.content.finished && timeline.backdrop.finished) {
        finish(timeline, RESULT_FINISHED)
      }
    }

    if (busy) {
      startTicking()
    }
  }

  private fun framesOf(array: ReadableArray): DoubleArray =
    DoubleArray(array.size()) { index -> array.getDouble(index) }

  override fun play(
    viewTag: Double,
    from: Double,
    to: Double,
    duration: Double,
    frames: ReadableArray,
    backdropDuration: Double,
    backdropFrames: ReadableArray,
    wait: Double,
    program: ReadableArray,
    // Only iOS gives the backdrop to its own animation system.
    backdropTag: Double,
    onEnd: Callback,
  ) {
    val tag = viewTag.toInt()
    val easing = framesOf(frames)
    val backdropEasing = framesOf(backdropFrames)
    val parsed = Program.parse(program)
    UiThreadUtil.runOnUiThread {
      val found = listen()
      if (found == null) {
        onEnd.invoke(RESULT_UNDELIVERED.toDouble())
        return@runOnUiThread
      }
      findIgnored(found)
      val replaced: Callback?
      synchronized(lock) {
        val timeline =
          timelines.getOrPut(tag) {
            Timeline().also {
              it.content.value = from
              it.backdrop.value = from
            }
          }
        replaced = timeline.onEnd
        timeline.onEnd = onEnd
        timeline.content.start(to, easing)
        timeline.backdrop.start(to, backdropEasing)
        timeline.active = true
        timeline.waiting = wait >= 0
        timeline.waitUntilNanos = System.nanoTime() + (wait * 1_000_000).toLong()
        timeline.armed = false
        timeline.armAttempts = 0
        timeline.startNanos = 0L
        timeline.program = parsed
        timeline.placed = false
        timeline.placeAttempts = 0
      }
      replaced?.invoke(RESULT_REPLACED.toDouble())
      startTicking()
    }
  }

  override fun stop(viewTag: Double, forget: Boolean) {
    val tag = viewTag.toInt()
    UiThreadUtil.runOnUiThread {
      val timeline =
        synchronized(lock) { if (forget) timelines.remove(tag) else timelines[tag] }
      if (timeline != null && timeline.active) {
        finish(timeline, RESULT_REPLACED)
      }
    }
  }

  override fun elapsed(viewTag: Double): Double {
    val start =
      synchronized(lock) { timelines[viewTag.toInt()]?.startNanos }
        // Nothing is known about this view: JavaScript uses its own clock.
        ?: return -1.0
    return if (start == 0L) 0.0 else (System.nanoTime() - start) / 1_000_000.0
  }

  override fun probe() {
    UiThreadUtil.runOnUiThread {
      val found = listen() ?: return@runOnUiThread
      findIgnored(found)
      probeFrames = ARM_FRAMES
      startTicking()
    }
  }

  // Swipe

  override fun watch(viewTag: Double) {
    UiThreadUtil.runOnUiThread { listen()?.let { findIgnored(it) } }
  }

  // One listener serves every view.
  override fun unwatch(viewTag: Double) = Unit

  override fun onEventDispatch(event: Event<*>) {
    if (event !is TouchEvent) {
      return
    }
    val type = event.getTouchEventType()
    val motion = event.getMotionEvent()
    synchronized(lock) {
      when (type) {
        TouchEventType.START ->
          if (motion.actionMasked == MotionEvent.ACTION_DOWN) {
            // What is still followed belongs to the touch before this one.
            follow?.over = true
            single = true
            downTime = motion.eventTime
            setPage(motion)
          } else {
            single = false
          }
        TouchEventType.MOVE ->
          if (single) {
            if (motion.pointerCount == 1) {
              setPage(motion)
              follow?.takeUnless { it.over }?.let { emit(it) }
            } else {
              single = false
            }
          }
        TouchEventType.END ->
          if (motion.actionMasked == MotionEvent.ACTION_UP) {
            single = false
          }
        TouchEventType.CANCEL -> single = false
      }
    }
  }

  private fun setPage(motion: MotionEvent) {
    pageX = PixelUtil.toDIPFromPixel(motion.getX(0)).toDouble()
    pageY = PixelUtil.toDIPFromPixel(motion.getY(0)).toDouble()
  }

  // UI thread, with the lock held. The arithmetic is the one of the modal's
  // PanResponder, so that both give the same position for the same finger.
  private fun emit(current: Follow) {
    val dx = pageX - current.x0
    val dy = pageY - current.y0
    val allowed: Boolean
    val offset: Double
    val travelled: Double
    when (current.direction) {
      UP -> {
        allowed = dy < 0
        offset = dy
        travelled = if (current.y0 > 0) 1 - pageY / current.y0 else 0.0
      }
      DOWN -> {
        allowed = dy > 0
        offset = dy
        travelled = (pageY - current.y0) / max(1.0, current.height - current.y0)
      }
      LEFT -> {
        allowed = dx < 0
        offset = dx
        travelled = if (current.x0 > 0) 1 - pageX / current.x0 else 0.0
      }
      else -> {
        allowed = dx > 0
        offset = dx
        travelled = (pageX - current.x0) / max(1.0, current.width - current.x0)
      }
    }
    if (!allowed) {
      return
    }
    current.offset = offset
    current.shown = 1 - travelled.coerceIn(0.0, 1.0)
    current.moved = true
    if (current.surfaceId == NO_SURFACE) {
      current.surfaceId = surfaceOf(current.viewTag)
    }
    dispatcher?.dispatchEvent(
      SwipeEvent(current.surfaceId, current.viewTag, current.offset, current.shown, ignored)
    )
  }

  // After JavaScript asks to follow a touch, the position is sent again for a
  // few frames. JavaScript attaches the animated values at the same moment,
  // and that takes a frame or two to reach the UI thread: an event sent
  // before then moves nothing.
  private fun catchUp(remaining: Int) {
    synchronized(lock) {
      val current = follow ?: return
      if (!single || current.over) {
        return
      }
      emit(current)
    }
    if (remaining > 1) {
      Choreographer.getInstance().postFrameCallback { catchUp(remaining - 1) }
    }
  }

  override fun begin(
    viewTag: Double,
    direction: Double,
    x0: Double,
    y0: Double,
    width: Double,
    height: Double,
    timestamp: Double,
  ): Boolean {
    synchronized(lock) {
      // JavaScript can be late: the touch it is handling may be over, and
      // another one may have begun since.
      if (!single || timestamp < downTime) {
        return false
      }
      follow = Follow(viewTag.toInt(), direction.toInt(), x0, y0, width, height)
    }
    UiThreadUtil.runOnUiThread { catchUp(ARM_FRAMES) }
    return true
  }

  override fun end(viewTag: Double): WritableMap {
    val ended =
      synchronized(lock) {
        follow?.takeIf { it.viewTag == viewTag.toInt() }?.also { follow = null }
      }
    val moved = ended?.moved == true
    return Arguments.createMap().apply {
      putBoolean("moved", moved)
      putDouble("offset", if (moved) ended!!.offset else 0.0)
      putDouble("shown", if (moved) ended!!.shown else 1.0)
    }
  }

  // The app has LayerView: it is built from the same sources as this module.
  override fun hasLayer(): Boolean = true

  override fun invalidate() {
    super.invalidate()
    UiThreadUtil.runOnUiThread {
      Choreographer.getInstance().removeFrameCallback(frameCallback)
      ticking = false
      dispatcher?.removeListener(this)
      dispatcher = null
      synchronized(lock) { timelines.clear() }
    }
  }

  companion object {
    const val NAME = NativeSbaiahmedModalSpec.NAME

    private const val UP = 0
    private const val DOWN = 1
    private const val LEFT = 2

    // How many frames a play, or a swipe, sends its position before it gives
    // up on an animated value taking it.
    private const val ARM_FRAMES = 10

    private const val RESULT_REPLACED = 0
    private const val RESULT_FINISHED = 1
    private const val RESULT_UNDELIVERED = 2
    private const val RESULT_UNWRITTEN = 3
  }
}
