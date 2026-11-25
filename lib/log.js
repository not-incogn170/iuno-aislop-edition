// Tagged console logger: const log = require('./log')('youtube'); log.error('failed:', err.message)
// Output looks like "13:05:42 [youtube] failed: ...". Set DEBUG=true in .env to also see log.debug lines.
const DEBUG = process.env.DEBUG === 'true';
const stamp = () => new Date().toTimeString().slice(0, 8);

module.exports = (tag) => {
  const print = (method) => (...args) => console[method](`${stamp()} [${tag}]`, ...args);
  return {
    info: print('log'),
    warn: print('warn'),
    error: print('error'),
    debug: DEBUG ? print('log') : () => {},
  };
};
