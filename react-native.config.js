// The native code is built and tested on React Native 0.88. An app on an
// older version does not link it, and the modal runs in JavaScript there.
let supported = false;
try {
  // eslint-disable-next-line @react-native/no-deep-imports
  const [major, minor] = require('react-native/package.json')
    .version.split('.')
    .map(Number);
  supported = major > 0 || minor >= 88;
} catch {
  // Not linked.
}

module.exports = {
  dependency: {
    platforms: supported
      ? { ios: {}, android: {} }
      : { ios: null, android: null },
  },
};
