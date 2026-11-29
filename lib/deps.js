const { spawn } = require('child_process');
const path = require('path');
const { fail } = require('./errors');
const log = require('./log')('deps');

const notReady = (message) => fail('notReady', message);

const run = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, opts);
    let stderr = '';
    proc.stderr.on('data', (d) => (stderr += d));
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim().slice(-300) || `exit code ${code}`))));
  });

const works = (bin, flag = '-version') => run(bin, [flag]).then(() => true, () => false);

const tryRequire = (name) => {
  try {
    return require(name);
  } catch {
    return null;
  }
};

function installPackage(name) {
  const win = process.platform === 'win32';
  return run(win ? 'npm.cmd' : 'npm', ['install', name, '--no-audit', '--no-fund'], {
    cwd: path.join(__dirname, '..'),
    shell: win,
  });
}

async function loadPackage(name) {
  let mod = tryRequire(name);
  if (mod) return mod;
  log.info(`${name} not found, installing it...`);
  try {
    await installPackage(name);
  } catch (e) {
    log.error(`${name} auto-install failed:`, e.message);
  }
  mod = tryRequire(name);
  if (!mod) throw notReady(`${name} is not available`);
  return mod;
}

const memo = (load) => {
  let promise;
  return () => {
    promise ??= load().catch((e) => {
      promise = undefined;
      throw e;
    });
    return promise;
  };
};

const loadFfmpeg = memo(async () => {
  if (await works('ffmpeg')) return 'ffmpeg';
  const bin = await loadPackage('ffmpeg-static');
  if (!(await works(bin))) throw notReady('ffmpeg is not available');
  process.env.FFMPEG_PATH = bin;
  return bin;
});

module.exports = { notReady, run, works, installPackage, loadPackage, memo, loadFfmpeg };
