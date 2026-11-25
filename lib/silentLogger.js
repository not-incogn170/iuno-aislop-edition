// A no-op logger with the interface Baileys expects (replaces pino({ level: 'silent' })).
const noop = () => {};
const silentLogger = {
  level: 'silent',
  trace: noop,
  debug: noop,
  info: noop,
  warn: noop,
  error: noop,
  fatal: noop,
  child: () => silentLogger,
};

module.exports = silentLogger;
