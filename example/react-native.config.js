const path = require('path');
const pkg = require('../package.json');

// Links the native code of the library, which lives one folder up.
module.exports = {
  dependencies: {
    [pkg.name]: {
      root: path.join(__dirname, '..'),
    },
  },
};
