import type { ComponentType, ReactNode } from 'react';
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';

export type LayerSizeEvent = NativeSyntheticEvent<{
  width: number;
  height: number;
}>;

export type LayerProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /**
   * Called when the layer is on screen, with the size of the area it covers,
   * and again when that size changes.
   */
  onSize?: (event: LayerSizeEvent) => void;
};

/**
 * The native view that shows its children in a layer over the app. There is
 * none on the web: Layer.native.tsx has the one of iOS and Android.
 */
export const Layer: ComponentType<LayerProps> | null = null;
