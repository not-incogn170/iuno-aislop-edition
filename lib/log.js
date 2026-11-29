const DEBUG = process.env.DEBUG === 'false';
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
