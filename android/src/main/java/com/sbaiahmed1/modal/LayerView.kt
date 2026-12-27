package com.sbaiahmed1.modal

import android.annotation.SuppressLint
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityEvent
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.config.ReactFeatureFlags
import com.facebook.react.uimanager.JSPointerDispatcher
import com.facebook.react.uimanager.JSTouchDispatcher
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.RootView
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.EventDispatcher
import com.facebook.react.views.view.ReactViewGroup
import java.util.WeakHashMap

/**
 * Shows the content of a modal in a layer over the app, where React Native
 * would open a dialog window. A layer is a view of the window the app is
 * already in, so it is there at once, and any number of them can be shown.
 *
 * The view itself stays where the modal is declared and draws nothing. Its
 * children go into a view of their own on top of the content of the window.
 */
internal class LayerView(private val reactContext: ThemedReactContext) : ViewGroup(reactContext) {
  private val container = LayerContainer(reactContext, this)
  private var target: ViewGroup? = null
  // The place of this opening among the others, from when the layer first
  // came on screen. Not from when the view was made: React Native makes the
  // view of a modal that is declared inside another one before the view of
  // that other one, and it has to be over it.
  private var opening = 0L

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  // The container answers for this view: a touch on an empty part of it
  // belongs to this view.
  override fun setId(id: Int) {
    super.setId(id)
    container.id = id
  }

  // React Native adds the children here. They go to the container.

  override fun addView(child: View?, index: Int) {
    container.addView(child, index)
  }

  override fun getChildCount(): Int = container.childCount

  override fun getChildAt(index: Int): View? = container.getChildAt(index)

  override fun removeView(child: View?) {
    if (child != null) {
      container.removeView(child)
    }
  }

  override fun removeViewAt(index: Int) {
    container.removeView(getChildAt(index))
  }

  // A screen reader finds the children in the container, not here.
  override fun addChildrenForAccessibility(outChildren: ArrayList<View>) = Unit

  override fun dispatchPopulateAccessibilityEvent(event: AccessibilityEvent): Boolean = false

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    follow()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    follow()
  }

  private val handler = Handler(Looper.getMainLooper())
  private var following = false
  // Whether React Native is done with the view.
  private var dropped = false
  private val followNow = Runnable {
    following = false
    if (isAttachedToWindow && !dropped) attach() else detach()
  }

  // The container follows the view: it is on top of the window of the view
  // while the view is in one, and nowhere otherwise. A container that stayed
  // behind would take every touch of the app.
  //
  // It follows a moment later, never from inside the calls above. Android
  // makes them while it adds, removes or draws the views around this one,
  // for example when a navigator takes a screen away, and a view that
  // leaves the window in the middle of that crashes the app.
  private fun follow() {
    if (!following) {
      following = true
      handler.post(followNow)
    }
  }

  // React Native is done with the view. It can still be in the window for a
  // moment, when React Native removes the views around it in one go.
  fun drop() {
    dropped = true
    follow()
  }

  private fun attach() {
    val root = rootView as? ViewGroup ?: return
    // The area that the app itself draws in. It leaves out the system bars
    // when the app does.
    val area = root.findViewById<ViewGroup>(android.R.id.content) ?: root
    if (target === area) {
      return
    }
    detach()
    target = area
    if (opening == 0L) {
      opening = LayerStack.nextOpening()
    }
    // Under the layers that opened after this one. A layer that comes back
    // with its screen, after a navigator had taken the screen away, is not
    // the last to open because it is the last to come back.
    area.addView(
      container,
      LayerStack.indexFor(area, opening),
      ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      ),
    )
    LayerStack.add(area, container, opening)
    // A container that comes back keeps its size, and Android does not say
    // it again. JavaScript has to learn that the layer is on screen again.
    if (container.width > 0 && container.height > 0) {
      reportSize(container.width, container.height)
    }
  }

  private fun detach() {
    val area = target ?: return
    target = null
    area.removeView(container)
    LayerStack.remove(area, container)
    // The modal is still shown for JavaScript: it learns that its layer has
    // left the screen.
    if (!dropped) {
      reportSize(0, 0)
    }
  }

  // Tells JavaScript that the layer is on screen, and how large the area
  // that it covers is. 0 by 0 says that it has left the screen.
  fun reportSize(width: Int, height: Int) {
    val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id) ?: return
    dispatcher.dispatchEvent(
      SizeEvent(
        UIManagerHelper.getSurfaceId(reactContext),
        id,
        PixelUtil.toDIPFromPixel(width.toFloat()).toDouble(),
        PixelUtil.toDIPFromPixel(height.toFloat()).toDouble(),
      )
    )
  }

  private class SizeEvent(
    surfaceId: Int,
    viewTag: Int,
    private val width: Double,
    private val height: Double,
  ) : Event<SizeEvent>(surfaceId, viewTag) {
    override fun getEventName(): String = EVENT_NAME

    override fun getEventData(): WritableMap =
      Arguments.createMap().apply {
        putDouble("width", width)
        putDouble("height", height)
      }
  }

  companion object {
    const val EVENT_NAME = "topSize"
  }
}

/**
 * The view on top of the window that holds the content of one modal. It is
 * outside the views of the app, so it sends the touches on it to JavaScript
 * itself, the way the root view of the app and the one of a dialog do. Like
 * a dialog, it takes every touch: nothing under it can be pressed.
 */
@SuppressLint("ViewConstructor")
internal class LayerContainer(
  private val reactContext: ThemedReactContext,
  private val layer: LayerView,
) : ReactViewGroup(reactContext), RootView {
  private val touchDispatcher = JSTouchDispatcher(this)
  private val pointerDispatcher: JSPointerDispatcher? =
    if (ReactFeatureFlags.dispatchPointerEvents) JSPointerDispatcher(this) else null

  private val eventDispatcher: EventDispatcher?
    get() = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w > 0 && h > 0) {
      layer.reportSize(w, h)
    }
  }

  override fun handleException(t: Throwable) {
    reactContext.reactApplicationContext.handleException(RuntimeException(t))
  }

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    eventDispatcher?.let { dispatcher ->
      touchDispatcher.handleTouchEvent(event, dispatcher, reactContext)
      pointerDispatcher?.handleMotionEvent(event, dispatcher, true)
    }
    return super.onInterceptTouchEvent(event)
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    eventDispatcher?.let { dispatcher ->
      touchDispatcher.handleTouchEvent(event, dispatcher, reactContext)
      pointerDispatcher?.handleMotionEvent(event, dispatcher, false)
    }
    super.onTouchEvent(event)
    // Without a child that takes the touch, this view takes it: the rest of
    // the gesture then comes here too, and nothing goes to the app under it.
    return true
  }

  override fun onInterceptHoverEvent(event: MotionEvent): Boolean {
    eventDispatcher?.let { pointerDispatcher?.handleMotionEvent(event, it, true) }
    return super.onInterceptHoverEvent(event)
  }

  override fun onHoverEvent(event: MotionEvent): Boolean {
    eventDispatcher?.let { pointerDispatcher?.handleMotionEvent(event, it, false) }
    return super.onHoverEvent(event)
  }

  @OptIn(UnstableReactNativeAPI::class)
  override fun onChildStartedNativeGesture(childView: View?, ev: MotionEvent) {
    eventDispatcher?.let { dispatcher ->
      touchDispatcher.onChildStartedNativeGesture(ev, dispatcher, reactContext)
      pointerDispatcher?.onChildStartedNativeGesture(childView, ev, dispatcher)
    }
  }

  override fun onChildEndedNativeGesture(childView: View, ev: MotionEvent) {
    eventDispatcher?.let { touchDispatcher.onChildEndedNativeGesture(ev, it) }
    pointerDispatcher?.onChildEndedNativeGesture()
  }

  // JavaScript still gets the touches when a child asks to keep them.
  override fun requestDisallowInterceptTouchEvent(disallowIntercept: Boolean) = Unit
}

/**
 * Keeps a screen reader inside the layer that is on top, as it is kept
 * inside a dialog: everything else in the same area is hidden from it for as
 * long as a layer is shown.
 */
internal object LayerStack {
  // The layers of each area, in the order their modals opened.
  private val layers = WeakHashMap<ViewGroup, MutableList<View>>()
  private val openings = WeakHashMap<View, Long>()
  private var lastOpening = 0L
  // What each hidden view was set to before.
  private val hidden = WeakHashMap<View, Int>()

  /** The place of a new opening: after every one before it. UI thread. */
  fun nextOpening(): Long = ++lastOpening

  // The first layer of the area that opened after `opening`, if any.
  private fun firstAfter(area: ViewGroup, opening: Long): View? =
    layers[area]?.firstOrNull { (openings[it] ?: 0L) > opening }

  /** Where in the area a layer goes: -1 is on top of everything. */
  fun indexFor(area: ViewGroup, opening: Long): Int =
    firstAfter(area, opening)?.let { area.indexOfChild(it) } ?: -1

  fun add(area: ViewGroup, container: View, opening: Long) {
    val shown = layers.getOrPut(area) { mutableListOf() }
    val at = shown.indexOfFirst { (openings[it] ?: 0L) > opening }
    openings[container] = opening
    if (at < 0) shown.add(container) else shown.add(at, container)
    apply(area)
  }

  fun remove(area: ViewGroup, container: View) {
    layers[area]?.remove(container)
    openings.remove(container)
    restore(container)
    apply(area)
  }

  private fun apply(area: ViewGroup) {
    val shown = layers[area].orEmpty()
    val top = shown.lastOrNull()
    for (index in 0 until area.childCount) {
      val child = area.getChildAt(index)
      if (top == null || child === top) {
        restore(child)
      } else {
        hide(child)
      }
    }
    if (shown.isEmpty()) {
      layers.remove(area)
    }
  }

  private fun hide(view: View) {
    if (!hidden.containsKey(view)) {
      hidden[view] = view.importantForAccessibility
    }
    view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  private fun restore(view: View) {
    hidden.remove(view)?.let { view.importantForAccessibility = it }
  }
}
