// One helper for the whole project. Works on Windows, macOS and Linux with Node only.
//   node tools/bidz.mjs install        npm install in every folder
//   node tools/bidz.mjs pin            uses the exact package versions the project was tested with
//   node tools/bidz.mjs env            writes every .env (local secrets are generated, never printed)
//   node tools/bidz.mjs build          builds every service, the gateway and the frontend
//   node tools/bidz.mjs start          starts everything in the background, logs in .run/
//   node tools/bidz.mjs status         asks the gateway which services are up
//   node tools/bidz.mjs stop           stops what "start" started
//   node tools/bidz.mjs admin EMAIL    gives a registered member the admin role
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVICES = ['account-service', 'listing-service', 'offers-service', 'balance-service', 'deal-service', 'notification-service', 'adminstration-service', 'chatting-service', 'api-gateway'];
const ALL = [...SERVICES, 'frontend'];
const runDir = path.join(root, '.run');
const pidFile = path.join(runDir, 'pids.json');
const win = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function npm(dir, args) {
  return new Promise((resolve) => {
    const child = spawn('npm', args, { cwd: path.join(root, dir), shell: win });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', (error) => resolve({ dir, code: 1, out: String(error) }));
    child.on('close', (code) => resolve({ dir, code, out }));
  });
}

async function everywhere(args, atOnce = 3) {
  const queue = [...ALL];
  let failed = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (queue.length) {
      const r = await npm(queue.shift(), args);
      console.log((r.code === 0 ? 'ok     ' : 'FAILED ') + r.dir);
      if (r.code !== 0) { failed++; console.log(r.out.slice(-3000)); }
    }
  }));
  if (failed) process.exitCode = 1;
}

function pin() {
  const versions = JSON.parse(fs.readFileSync(path.join(root, 'tools/versions.json'), 'utf8'));
  for (const dir of ALL) {
    const file = path.join(root, dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const part of ['dependencies', 'devDependencies']) {
      for (const name of Object.keys(pkg[part] ?? {})) pkg[part][name] = versions[dir]?.[name] ?? versions.default[name] ?? pkg[part][name];
    }
    fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  }
  console.log('Exact versions written to every package.json. Install again.');
}

function readEnv(file) {
  if (!fs.existsSync(file)) return {};
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  return Object.fromEntries(lines.filter((l) => /^[A-Z_0-9]+=/i.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
}

// .env.setup (never committed) can hold MONGODB_URI=... The person types it there, not in the chat.
function env() {
  const setup = readEnv(path.join(root, '.env.setup'));
  const mongo = setup.MONGODB_URI || 'mongodb://localhost:27017';
  const old = readEnv(path.join(root, 'offers-service/.env'));
  const secrets = {
    MONGODB_URI: mongo,
    JWT_SECRET: old.JWT_SECRET || randomBytes(32).toString('hex'),
    WEBHOOK_SECRET: old.WEBHOOK_SECRET || randomBytes(32).toString('hex'),
  };
  for (const dir of SERVICES) {
    const text = fs.readFileSync(path.join(root, dir, '.env.example'), 'utf8');
    const lines = text.split(/\r?\n/).map((l) => {
      const key = l.slice(0, l.indexOf('='));
      return secrets[key] ? key + '=' + secrets[key] : l;
    });
    if (dir === 'listing-service') lines.unshift('ACCOUNT_SERVICE_URL=http://localhost:3001');
    fs.writeFileSync(path.join(root, dir, '.env'), lines.join('\n'));
  }
  const front = fs.readFileSync(path.join(root, 'frontend/.env.example'), 'utf8')
    .replace(/^(NEXT_PUBLIC_MOCK_\w+)=.*$/gm, '$1=false')
    .replace(/^(NEXT_PUBLIC_\w+_URL)=.*$/gm, '$1=http://localhost:8080');
  fs.writeFileSync(path.join(root, 'frontend/.env.local'), front);
  console.log('Wrote 9 .env files and frontend/.env.local. Database: ' + (setup.MONGODB_URI ? 'the address in .env.setup' : 'mongodb://localhost:27017'));
}

async function health() {
  try {
    return await (await fetch('http://localhost:8080/health', { signal: AbortSignal.timeout(4000) })).json();
  } catch {
    return null;
  }
}

async function start() {
  if (fs.existsSync(pidFile)) { console.log('Already started. Run "stop" first.'); return; }
  fs.mkdirSync(runDir, { recursive: true });
  const pids = {};
  for (const dir of ALL) {
    const cwd = path.join(root, dir);
    const log = fs.openSync(path.join(runDir, dir + '.log'), 'w');
    const built = fs.existsSync(path.join(cwd, '.next/BUILD_ID'));
    const args = dir === 'frontend' ? ['node_modules/next/dist/bin/next', built ? 'start' : 'dev', '-p', '3000'] : ['dist/main'];
    const child = spawn(process.execPath, args, { cwd, detached: true, stdio: ['ignore', log, log], windowsHide: true });
    child.unref();
    pids[dir] = child.pid;
  }
  fs.writeFileSync(pidFile, JSON.stringify(pids));
  let h = null;
  for (let i = 0; i < 45 && h?.status !== 'ok'; i++) { await sleep(1000); h = await health(); }
  console.log(h ? JSON.stringify(h) : 'The gateway does not answer. Read the logs in .run/');
  if (h?.status !== 'ok') process.exitCode = 1;
  else console.log('Site: http://localhost:3000   Gateway: http://localhost:8080/health');
}

function stop() {
  if (!fs.existsSync(pidFile)) { console.log('Nothing to stop.'); return; }
  for (const [dir, pid] of Object.entries(JSON.parse(fs.readFileSync(pidFile, 'utf8')))) {
    if (win) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
    else try { process.kill(-pid); } catch { /* it already stopped */ }
    console.log('stopped ' + dir);
  }
  fs.rmSync(pidFile);
}

async function admin(email) {
  if (!email) throw new Error('Usage: node tools/bidz.mjs admin EMAIL');
  const mongoose = createRequire(path.join(root, 'account-service/package.json'))('mongoose');
  await mongoose.connect(readEnv(path.join(root, 'account-service/.env')).MONGODB_URI, { dbName: 'bidz-account' });
  const r = await mongoose.connection.collection('users').updateOne({ email: email.toLowerCase() }, { $set: { role: 'admin' } });
  await mongoose.disconnect();
  console.log(r.matchedCount ? 'Done. Sign out and in again to use the admin role.' : 'No member has that email. Sign up first.');
  if (!r.matchedCount) process.exitCode = 1;
}

const [command, arg] = process.argv.slice(2);
if (command === 'install') await everywhere(['install', '--no-audit', '--no-fund']);
else if (command === 'pin') pin();
else if (command === 'env') env();
else if (command === 'build') await everywhere(['run', 'build']);
else if (command === 'start') await start();
else if (command === 'status') console.log(JSON.stringify(await health()));
else if (command === 'stop') stop();
else if (command === 'admin') await admin(arg);
else console.log('Commands: install, pin, env, build, start, status, stop, admin EMAIL');
