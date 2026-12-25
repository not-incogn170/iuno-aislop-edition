const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const RESTART_CODE = 42;

const exec = (cmd, args) =>
  new Promise((resolve, reject) => {
    const options = { cwd: ROOT, timeout: 5 * 60 * 1000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } };
    const done = (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim()));
    // npm is a .cmd file on Windows, so it needs a shell there
    execFile(cmd, args, { ...options, shell: process.platform === 'win32' && cmd === 'npm' }, done);
  });

async function update() {
  const head = () => exec('git', ['rev-parse', 'HEAD']);
  const before = await head();
  await exec('git', ['pull', '--ff-only']);
  const after = await head();
  if (before === after) return { updated: false };

  const changed = (await exec('git', ['diff', '--name-only', before, after])).split('\n');
  if (changed.includes('package.json')) await exec('npm', ['install']);
  return { updated: true, from: before.slice(0, 7), to: after.slice(0, 7) };
}

// true when something will start the bot again after it exits
const canRestart = () => process.env.IUNO_SUPERVISED === '1' || process.env.pm_id !== undefined;
const restart = () => setTimeout(() => process.exit(RESTART_CODE), 3000);

module.exports = { update, canRestart, restart, RESTART_CODE };
