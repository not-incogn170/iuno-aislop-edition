// Runs the bot and starts it again after the owner's update command.
const path = require('path');
const { fork } = require('child_process');
const { RESTART_CODE } = require('./lib/selfupdate');

let child;
function start() {
  child = fork(path.join(__dirname, 'index.js'), { cwd: __dirname, env: { ...process.env, IUNO_SUPERVISED: '1' } });
  child.on('exit', (code) => (code === RESTART_CODE ? start() : process.exit(code ?? 1)));
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
start();
