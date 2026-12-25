package com.sbaiahmed1.modal

import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.viewmanagers.SbaiahmedModalLayerManagerDelegate
import com.facebook.react.viewmanagers.SbaiahmedModalLayerManagerInterface

/** Makes the views that show a modal in a layer over the app. */
@ReactModule(name = LayerManager.NAME)
internal class LayerManager :
  ViewGroupManager<LayerView>(), SbaiahmedModalLayerManagerInterface<LayerView> {
  private val delegate: ViewManagerDelegate<LayerView> = SbaiahmedModalLayerManagerDelegate(this)

  override fun getDelegate(): ViewManagerDelegate<LayerView> = delegate

  override fun getName(): String = NAME

  override fun createViewInstance(reactContext: ThemedReactContext): LayerView =
    LayerView(reactContext)

  override fun onDropViewInstance(view: LayerView) {
    super.onDropViewInstance(view)
    view.detach()
  }

  override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
    mutableMapOf(LayerView.EVENT_NAME to mutableMapOf("registrationName" to "onSize"))

  companion object {
    const val NAME = "SbaiahmedModalLayer"
  }
}
