import library from '../../../package.json';

/** The library's major version, read when the site is built. */
const [major = '0', minor = '0'] = library.version.split('.');

/** The version the docs cover: the major one, with the minor one before 1.0. */
export const MAJOR_VERSION = major === '0' ? `${major}.${minor}` : major;
