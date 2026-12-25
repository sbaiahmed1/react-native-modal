import type { ComponentType } from 'react';

import NativeLayer from './SbaiahmedModalLayerNativeComponent';
import type { LayerProps } from './Layer';

export type { LayerProps, LayerSizeEvent } from './Layer';

/**
 * The native view that shows its children in a layer over the app. It only
 * works in an app that has the native code of the library: `hasLayer` in
 * native.ts tells.
 */
export const Layer: ComponentType<LayerProps> | null =
  NativeLayer as unknown as ComponentType<LayerProps>;
