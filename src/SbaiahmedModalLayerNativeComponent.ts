import { codegenNativeComponent } from 'react-native';
import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';

// The native view that shows the content of a modal in a layer over the
// app. It is only read by the code generator of React Native and by
// Layer.native.tsx: it does not exist on the web.

type SizeEvent = Readonly<{
  width: CodegenTypes.Double;
  height: CodegenTypes.Double;
}>;

export interface NativeProps extends ViewProps {
  /**
   * Called when the layer is on screen, with the size of the area it covers,
   * and again when that size changes. Called with 0 by 0 when the layer
   * leaves the screen while its view is still mounted.
   */
  onSize?: CodegenTypes.DirectEventHandler<SizeEvent>;
}

export default codegenNativeComponent<NativeProps>(
  'SbaiahmedModalLayer'
) as HostComponent<NativeProps>;
