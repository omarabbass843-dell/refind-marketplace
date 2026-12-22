// Fills the running site with a demo story and takes every screenshot the documents use.
// Start everything first (node tools/bidz.mjs start), then: node tools/screenshots.mjs
// Uses the local site only. Every run signs up new demo members (@bidz.test).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/service-docs/screenshots');
const GATE = 'http://localhost:8080';
const SITE = 'http://localhost:3000';
fs.mkdirSync(out, { recursive: true });

async function call(method, url, token, body) {
  const r = await fetch(GATE + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(method + ' ' + url + ' -> ' + r.status + ' ' + text);
  return text ? JSON.parse(text) : null;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Date.now().toString(36);
async function member(name, location) {
  const email = name.split(' ')[0].toLowerCase() + '.' + tag + '@bidz.test';
  const { accessToken } = await call('POST', '/auth/register', null, { name, email, password: 'demo-pass-1', location });
  return { email, token: accessToken, id: (await call('GET', '/users/me', accessToken)).id };
}

// ---- the story ----
const buyer = await member('Nadia Haddad', 'Zamalek, Cairo');
const seller = await member('Karim Aziz', 'Heliopolis, Cairo');
const boss = await member('Admin Desk', 'Cairo');
if (spawnSync(process.execPath, [path.join(root, 'tools/bidz.mjs'), 'admin', boss.email], { stdio: 'inherit' }).status !== 0) process.exit(1);
boss.token = (await call('POST', '/auth/login', null, { email: boss.email, password: 'demo-pass-1' })).accessToken;
await call('PATCH', '/users/me', seller.token, { bio: 'Cameras and audio gear, always tested before sale.' });

const add = (title, category, condition, priceCents, summary, history) =>
  call('POST', '/listings', seller.token, { title, category, condition, priceCents, location: 'Heliopolis, Cairo', summary, history, images: [] });
const camera = await add('Leica M3 with 50mm Summicron', 'Cameras & Optics', 'Very Good', 145000, 'Shutter speeds are accurate and the glass is clean.', 'One owner since 2014');
const deck = await add('Technics SL-1200 turntable', 'Audio & Hi-Fi', 'Like New', 68000, 'New belt and cartridge.', 'Serviced in 2025');
const chair = await add('Teak lounge chair', 'Furniture & Objects', 'Good', 32000, 'Solid frame, new cushions.', 'From a family home');
const bowl = await add('Hand-thrown stoneware bowl', 'Ceramics', 'New / Unused', 4500, 'Glazed in deep green.', 'Made in Fayoum');
const asked = await call('POST', `/listings/${camera.id}/questions`, buyer.token, { question: 'Any haze in the lens?' });
await call('PATCH', `/listings/${camera.id}/questions/${asked.qa[0].id}`, seller.token, { answer: 'Clean glass, no haze.' });

const deal = async (item, amountCents) => {
  const offer = await call('POST', '/offers', buyer.token, { listingId: item.id, amountCents, message: 'Can meet Tuesday afternoon.', meetupNote: 'Korba Square' });
  await call('POST', `/offers/${offer.id}/accept`, seller.token);
  await sleep(700);
  return offer;
};
await deal(bowl, 4000);
const bowlDeal = (await call('GET', '/deals', buyer.token)).find((d) => d.listingId === bowl.id);
await call('POST', `/deals/${bowlDeal.id}/confirm`, buyer.token);
await call('POST', `/deals/${bowlDeal.id}/confirm`, seller.token);
await call('POST', `/deals/${bowlDeal.id}/reviews`, buyer.token, { rating: 5, comment: 'Punctual and clear communication.' });
const cameraOffer = await deal(camera, 132000);
const deckOffer = await call('POST', '/offers', buyer.token, { listingId: deck.id, amountCents: 61000, message: 'Would love to hear it first.' });
await call('POST', '/reports', buyer.token, { listingId: chair.id, reason: 'The photo does not match the description.' });
const talk = (await call('GET', `/conversations?offerId=${cameraOffer.id}`, buyer.token))[0];
await call('POST', `/conversations/${talk.id}/messages`, buyer.token, { text: 'Hi Karim, does Tuesday at 5 work for you?' });

// ---- the pictures ----
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function window(token) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 1.5 });
  if (token) await context.addInitScript((t) => localStorage.setItem('bidz_token', t), token);
  return context.newPage();
}
async function open(page, url) {
  await page.goto(url.startsWith('http') ? url : SITE + url, { waitUntil: 'load' });
  await sleep(1500); // not "networkidle": the long poll keeps one request open on purpose
}
const save = async (page, name) => {
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log('saved ' + name);
};

// /featured is ISR: the stored page can be a minute old, so wait until it shows the new listings.
for (let i = 0; i < 18; i++) {
  await fetch(SITE + '/community');
  if ((await (await fetch(SITE + '/featured')).text()).includes(deck.id)) break;
  if (i === 0) console.log('waiting up to 90 seconds for /featured to renew itself');
  await sleep(5000);
}

const guest = await window();
const nadia = await window(buyer.token);
const karim = await window(seller.token);
const admin = await window(boss.token);

async function shoot(page, list) {
  for (const [url, name] of list) { await open(page, url); await save(page, name); }
}
await Promise.all([
  shoot(guest, [['/auth', 'sign-in'], ['/featured', 'featured'], ['/categories', 'categories'], ['/members/' + seller.id, 'member'], ['/community', 'community'], ['/status', 'status'], ['/moderation-rules', 'moderation-rules'], [GATE + '/health', 'gateway-health']]),
  shoot(nadia, [['/browse', 'market'], ['/listings/' + camera.id, 'listing-details'], ['/offers', 'offers-sent'], ['/balance', 'balance'], ['/notifications', 'notifications'], ['/deals', 'deals']]),
  shoot(karim, [['/create', 'create-listing'], ['/listings', 'my-listings'], ['/offers?tab=received', 'offers-received'], ['/account', 'account'], ['/chatting?offerId=' + cameraOffer.id + '&listingId=' + camera.id, 'chat-open']]),
]);

// WebSocket: the buyer types, the seller's window shows it without a refresh.
await open(nadia, '/chatting?offerId=' + cameraOffer.id + '&listingId=' + camera.id);
const line = 'Great, see you at Korba Square.';
await nadia.getByPlaceholder('Write a message').fill(line);
await nadia.getByRole('button', { name: 'Send', exact: true }).click();
await karim.locator('p', { hasText: line }).last().waitFor({ timeout: 8000 });
await save(karim, 'chat-live');
fs.rmSync(path.join(out, 'chat-open.png'));

// Long poll: the seller declines, the buyer's bell and credits change without a refresh.
await call('POST', '/notifications/read-all', buyer.token);
await open(nadia, '/browse');
await save(nadia, 'bell-before');
await call('POST', `/offers/${deckOffer.id}/reject`, seller.token);
await nadia.getByRole('link', { name: 'Notification', exact: true }).first().getByText('1', { exact: true }).waitFor({ timeout: 8000 });
await sleep(500);
await save(nadia, 'bell-after');

// Admin tabs, with live traffic over SSE.
await open(admin, '/administration');
await save(admin, 'admin-listings');
await admin.getByRole('button', { name: 'View Statistics' }).click();
await sleep(1200);
await save(admin, 'admin-stats');
await admin.getByRole('button', { name: 'Live Traffic' }).click();
await sleep(1500);
await call('POST', '/balance/top-up', buyer.token, { amount: 5 });
await sleep(1000);
await save(admin, 'admin-traffic');
await browser.close();
console.log('Screenshots are in docs/service-docs/screenshots. Open a few and check them.');
