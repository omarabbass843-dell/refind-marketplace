// One command to run Bidz:  node run.mjs        To stop:  node run.mjs stop
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
process.chdir(root);
const fail = (text) => { console.error('\n' + text); process.exit(1); };
const run = (cmd, args, quiet) => spawnSync(cmd, args, { stdio: quiet ? 'ignore' : 'inherit' }).status === 0;
const bidz = (command) => {
  console.log(`\n== ${command} ==`);
  if (!run(process.execPath, ['tools/bidz.mjs', command])) fail(`"${command}" did not finish. Copy the messages above and ask for help.`);
};

if (process.argv[2] === 'stop') { bidz('stop'); process.exit(0); }

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 24 || (major === 24 && minor < 9)) fail(`Node.js 24.9 or newer is needed (you have ${process.versions.node}). Get it from https://nodejs.org`);

const running = await fetch('http://localhost:8080/health', { signal: AbortSignal.timeout(3000) })
  .then((r) => r.json()).then((h) => h.status === 'ok').catch(() => false);
if (running) { console.log('Bidz is already running: http://localhost:3000'); process.exit(0); }

// Clear what an earlier run left. A list from before the last restart is only deleted, never used to stop processes.
const pids = '.run/pids.json';
if (fs.existsSync(pids)) {
  if (fs.statSync(pids).mtimeMs < Date.now() - os.uptime() * 1000) fs.rmSync(pids);
  else bidz('stop');
}

// .env.setup may hold the Atlas address with <db_password> left in it. The password is asked for here,
// tried against the database, and saved only if it works. It is never printed.
async function askPassword() {
  const template = fs.readFileSync('.env.setup', 'utf8');
  if (!template.includes('<db_password>')) return;
  const mongoose = createRequire(path.join(root, 'account-service/package.json'))('mongoose');
  for (let attempt = 1; attempt <= 3; attempt++) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    const answer = new Promise((resolve) => rl.question('\nType your Atlas database password and press Enter (nothing will show): ', resolve));
    rl._writeToOutput = () => {};
    const password = await answer;
    rl.close();
    const text = template.replace('<db_password>', () => encodeURIComponent(password));
    const uri = /^MONGODB_URI=(.+)$/m.exec(text)[1].trim();
    console.log('\nTrying the database...');
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
      await mongoose.disconnect();
      fs.writeFileSync('.env.setup', text);
      console.log('Connected to Atlas.');
      return;
    } catch (error) {
      await mongoose.disconnect().catch(() => {});
      const why = String(error.message).replaceAll(uri, '(address)');
      console.log('Could not connect: ' + why);
      if (!/auth/i.test(why)) fail('In Atlas, open Network Access, add your current IP address, wait a minute, then run this again.');
      console.log('The username or password is wrong.');
    }
  }
  fail('Set a new password in Atlas under Database Access, then run this again.');
}

const mongoUp = () => new Promise((resolve) => {
  const s = net.connect(27017, 'localhost');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});
const ownDatabase = fs.existsSync('.env.setup') && /^MONGODB_URI=\S/m.test(fs.readFileSync('.env.setup', 'utf8'));
if (!ownDatabase && !(await mongoUp())) {
  console.log('\n== database ==');
  if (!run('docker', ['info'], true)) fail('No database found. Open Docker Desktop (or start MongoDB), wait until it is running, then run this again.');
  if (!run('docker', ['start', 'bidz-mongo'], true) && !run('docker', ['run', '-d', '--name', 'bidz-mongo', '-p', '27017:27017', 'mongo:7'])) fail('Could not start MongoDB in Docker.');
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { await new Promise((r) => setTimeout(r, 1000)); up = await mongoUp(); }
  if (!up) fail('MongoDB did not start.');
}

if (!fs.existsSync('.run/installed')) {
  bidz('install');
  fs.mkdirSync('.run', { recursive: true });
  fs.writeFileSync('.run/installed', '');
}
if (ownDatabase) await askPassword();
bidz('env');
bidz('build');
bidz('start');
console.log('\nBidz is running: http://localhost:3000\nTo stop it: node run.mjs stop');
