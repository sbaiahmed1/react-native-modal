// The native code needs the New Architecture, which every app is on since
// React Native 0.82. It is built and run on 0.82 to 0.88. An app on an older
// version does not link it, and the modal runs in JavaScript there.
let supported = false;
try {
  // eslint-disable-next-line @react-native/no-deep-imports
  const [major, minor] = require('react-native/package.json')
    .version.split('.')
    .map(Number);
  supported = major > 0 || minor >= 82;
} catch {
  // Not linked.
}

module.exports = {
  dependency: {
    platforms: supported
      ? {
          ios: {},
          android: {
            // The layer of a modal has a shadow node of its own, which the
            // code that React Native generates cannot describe.
            cmakeListsPath: 'src/main/jni/CMakeLists.txt',
            componentDescriptors: [
              'SbaiahmedModalLayerRootComponentDescriptor',
            ],
          },
        }
      : { ios: null, android: null },
  },
};
