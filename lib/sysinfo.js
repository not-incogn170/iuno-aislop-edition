// Uptime and general server info. Nothing here identifies the machine: no hostname, IP address,
// user names, paths or environment values are ever returned.
const os = require('os');

// 93784 -> "1d 2h 3m 4s" (zero parts are left out; under a minute shows seconds only)
function formatDuration(totalSeconds) {
  let s = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const parts = [d && `${d}d`, h && `${h}h`, m && `${m}m`, (s || !(d || h || m)) && `${s}s`].filter(Boolean);
  return parts.join(' ');
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(bytes >= 1024 ** 3 ? 0 : 1)} MB`;
const PLATFORMS = { linux: 'Linux', darwin: 'macOS', win32: 'Windows', android: 'Android', freebsd: 'FreeBSD' };

function getServerInfo() {
  const total = os.totalmem();
  const free = os.freemem();
  const cpus = os.cpus() || [];
  const [l1, l5, l15] = os.loadavg(); // always 0 on Windows
  return {
    botUptime: formatDuration(process.uptime()),
    serverUptime: formatDuration(os.uptime()),
    os: PLATFORMS[os.platform()] || os.platform(),
    arch: os.arch(),
    cores: cpus.length || '?',
    load: os.platform() === 'win32' ? 'n/a' : `${l1.toFixed(2)} ${l5.toFixed(2)} ${l15.toFixed(2)}`,
    ramUsed: mb(total - free),
    ramTotal: mb(total),
    ramPercent: total ? Math.round(((total - free) / total) * 100) : 0,
    botMemory: mb(process.memoryUsage().rss),
    node: process.version,
  };
}

module.exports = { formatDuration, getServerInfo };
