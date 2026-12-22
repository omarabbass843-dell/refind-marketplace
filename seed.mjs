// Fills Bidz with demo data:  node seed.mjs
// Everything goes through the services' own API, so their rules create the credits, ledger entries,
// offer counts, deals, conversations, notifications and ratings. Safe to run again: it only adds what is missing.
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAT, LISTINGS, MEMBERS, OFFERS, QUESTIONS, REVIEWS } from './tools/seed-data.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
process.chdir(root);
const GATEWAY = process.env.GATEWAY ?? 'http://localhost:8080';
const SITE = process.env.SITE ?? 'http://localhost:3000';
const PORTS = { account: 3001, listing: 3002, offers: 3003, balance: 3004, deal: 3005, chatting: 3008 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readEnv = (file) => Object.fromEntries((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split(/\r?\n/)
  .filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const healthy = () => fetch(GATEWAY + '/health', { signal: AbortSignal.timeout(5000) }).then((r) => r.json()).then((h) => h.status === 'ok').catch(() => false);

// The services are called directly, so the gateway's request limit does not get in the way.
async function api(service, method, url, token, body) {
  const res = await fetch(`http://localhost:${PORTS[service]}${url}`, {
    method,
    headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`${method} ${service}${url}: ${res.status} ${data?.message ?? ''}`), { status: res.status });
  return data;
}

// A relevant picture from Wikimedia Commons. If it cannot be reached, a category picture is used.
const unsplash = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;
const FALLBACK = {
  'Cameras & Optics': 'photo-1516035069371-29a1b244cc32', 'Furniture & Objects': 'photo-1503602642458-232111445657',
  'Audio & Hi-Fi': 'photo-1545454675-3531b543be5d', 'Books & Print': 'photo-1544716278-ca5e3f4abd8c',
  'Ceramics': 'photo-1610701596007-11502861dcfa', 'Watches & Tools': 'photo-1524592094714-0f0654e20314',
};
let pictureMisses = 0;
async function picture(search, category) {
  const query = new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '5',
    gsrsearch: search + ' filetype:bitmap', prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '960' });
  try {
    await sleep(300);
    const res = await fetch('https://commons.wikimedia.org/w/api.php?' + query, { headers: { 'User-Agent': 'BidzCourseProjectSeeder/1.0' }, signal: AbortSignal.timeout(8000) });
    const pages = Object.values((await res.json()).query?.pages ?? {}).sort((a, b) => a.index - b.index);
    const hit = pages.map((p) => p.imageinfo?.[0]).find((i) => i && /jpeg|png/.test(i.mime) && i.thumburl);
    if (hit) return hit.thumburl;
  } catch { /* use the fallback */ }
  pictureMisses++;
  return unsplash(FALLBACK[category]);
}

async function main() {
  if (!(await healthy())) {
    console.log('Bidz is not fully running. Starting it first...');
    spawnSync(process.execPath, ['run.mjs'], { stdio: 'inherit' });
    if (!(await healthy())) throw new Error('The eight services are not all up. See the logs in .run/ and run this again.');
  }

  const env = readEnv('account-service/.env');
  if (!env.JWT_SECRET || !env.MONGODB_URI) throw new Error('account-service/.env is missing. Run: node run.mjs');
  // Same password for all demo members, different on every installation, never committed.
  const password = process.env.DEMO_PASSWORD ?? 'Demo-' + createHmac('sha256', env.JWT_SECRET).update('bidz-demo').digest('hex').slice(0, 12);

  console.log('Demo members...');
  const people = {};
  for (const [key, name, location, bio] of MEMBERS) {
    const email = `${key}@demo.bidz.example`;
    let token;
    try {
      token = (await api('account', 'POST', '/auth/login', null, { email, password })).accessToken;
    } catch (error) {
      if (error.status !== 401) throw error;
      try {
        token = (await api('account', 'POST', '/auth/register', null, { name, email, password, location })).accessToken;
      } catch (again) {
        if (again.status !== 409) throw again;
        throw new Error(`${email} already exists with another password. It was left as it is. Set DEMO_PASSWORD to that password and run again.`);
      }
    }
    const me = await api('account', 'GET', '/users/me', token);
    if (!me.bio) await api('account', 'PATCH', '/users/me', token, { bio });
    // Signing up gives 10 credits. Top up only a member who has run low.
    if ((await api('balance', 'GET', '/balance/me', token)).credits < 4) await api('balance', 'POST', '/balance/top-up', token, { amount: 10 });
    people[key] = { token, id: me.id, location, email };
  }
  fs.mkdirSync('.run', { recursive: true });
  fs.writeFileSync('.run/demo-logins.txt', `Password for every demo member: ${password}\n` + Object.values(people).map((p) => p.email).join('\n') + '\n');

  // Currency, "featured" and removed listings have no public call, so the listing database is used for those only.
  const mongoose = createRequire(path.join(root, 'listing-service/package.json'))('mongoose');
  const db = await mongoose.createConnection(readEnv('listing-service/.env').MONGODB_URI, { dbName: 'bidz-listing' }).asPromise();
  const collection = db.collection('listings');

  console.log('Listings...');
  const listings = [];
  const keys = MEMBERS.map((m) => m[0]);
  const mine = {};
  let n = 0;
  for (const [category, items] of Object.entries(LISTINGS)) {
    for (const [title, price, condition, featured, search, summary] of items) {
      // Seller: spread over the members, never the buyer of an offer on the same item.
      const buyers = OFFERS.filter((o) => o[1] === n).map((o) => o[0]);
      let s = n % keys.length;
      while (buyers.includes(keys[s])) s = (s + 1) % keys.length;
      const seller = people[keys[s]];
      mine[keys[s]] ??= await api('listing', 'GET', '/listings/mine', seller.token);
      let item = mine[keys[s]].find((l) => l.title === title);
      if (!item) {
        const stored = await collection.findOne({ sellerId: seller.id, title });
        if (stored) item = { id: String(stored._id), title, status: stored.status, qa: stored.qa ?? [] };
      }
      if (!item) {
        item = await api('listing', 'POST', '/listings', seller.token, {
          title, category, condition, priceCents: price * 100, location: seller.location, summary,
          history: 'Demo listing', images: [await picture(search, category)],
        });
        console.log('  + ' + title);
      }
      // A listing left with a general picture gets another try on the next run.
      else if (item.images?.[0] === unsplash(FALLBACK[category])) {
        const better = await picture(search, category);
        if (better !== item.images[0]) await collection.updateOne({ _id: new mongoose.Types.ObjectId(item.id) }, { $set: { images: [better] } });
      }
      await collection.updateOne({ _id: new mongoose.Types.ObjectId(item.id) }, { $set: { currency: 'EGP', featured } });
      if (n % 5 === 0 && item.status === 'active') {
        const [question, answer] = QUESTIONS[(n / 5) % QUESTIONS.length];
        const asker = people[keys[(s + 1) % keys.length]];
        let q = item.qa.find((x) => x.question === question);
        if (!q) q = (await api('listing', 'POST', `/listings/${item.id}/questions`, asker.token, { question })).qa.at(-1);
        if (!q.answer) await api('listing', 'PATCH', `/listings/${item.id}/questions/${q.id ?? q._id}`, seller.token, { answer });
      }
      listings.push({ ...item, seller });
      n++;
    }
  }
  await db.close();

  console.log('Offers, deals, conversations and reviews...');
  let skipped = 0;
  for (const [who, index, amount, target] of OFFERS) {
    const buyer = people[who];
    const listing = listings[index];
    const seller = listing.seller;
    try {
      let offer = (await api('offers', 'GET', '/offers/sent', buyer.token)).find((o) => o.listingId === listing.id);
      offer ??= await api('offers', 'POST', '/offers', buyer.token, { listingId: listing.id, amountCents: amount * 100, message: 'Is it still available? I can collect this week.' });
      if (offer.status === 'pending') {
        if (target === 'rejected') await api('offers', 'POST', `/offers/${offer.id}/reject`, seller.token);
        if (target === 'withdrawn') await api('offers', 'POST', `/offers/${offer.id}/withdraw`, buyer.token);
        if (target === 'accepted' || target === 'completed') offer = await api('offers', 'POST', `/offers/${offer.id}/accept`, seller.token);
      }
      if (!(target === 'accepted' || target === 'completed') || !['accepted', 'completed'].includes(offer.status)) continue;

      // The conversation is opened in the background by the Offers service.
      let talk;
      for (let i = 0; i < 20 && !talk; i++) {
        talk = (await api('chatting', 'GET', '/conversations?offerId=' + offer.id, buyer.token))[0];
        if (!talk) await sleep(500);
      }
      if (talk) {
        const said = (await api('chatting', 'GET', `/conversations/${talk.id}/messages`, buyer.token)).map((m) => m.text);
        // Only fill a conversation that is empty or holds a part of the demo text.
        if (said.every((text, i) => CHAT[i]?.[1] === text)) {
          for (const [from, text] of CHAT.slice(said.length)) await api('chatting', 'POST', `/conversations/${talk.id}/messages`, from === 'buyer' ? buyer.token : seller.token, { text });
        }
      } else console.log('  no conversation for the offer on ' + listing.title);

      if (target !== 'completed') continue;
      const findDeal = async () => (await api('deal', 'GET', '/deals', buyer.token)).find((d) => d.offerId === offer.id);
      let deal = await findDeal();
      if (!deal) continue;
      if (!deal.buyerConfirmed) deal = await api('deal', 'POST', `/deals/${deal.id}/confirm`, buyer.token);
      if (!deal.sellerConfirmed) deal = await api('deal', 'POST', `/deals/${deal.id}/confirm`, seller.token);
      for (const [side, person, done] of [['buyer', buyer, deal.buyerRated], ['seller', seller, deal.sellerRated]]) {
        const [comment, rating] = REVIEWS[side];
        if (!done) await api('deal', 'POST', `/deals/${deal.id}/reviews`, person.token, { rating, comment });
      }
    } catch (error) {
      skipped++;
      console.log(`  skipped offer by ${who} on "${listing.title}": ${error.message}`);
    }
  }

  console.log('\nChecking...');
  const active = await (await fetch(GATEWAY + '/listings/public/active')).json();
  const demo = (await Promise.all(Object.values(people).map((p) => api('listing', 'GET', '/listings/mine', p.token)))).flat();
  const count = async (service, url) => (await Promise.all(Object.values(people).map((p) => api(service, 'GET', url, p.token)))).flat();
  const offers = await count('offers', '/offers/sent');
  const deals = new Map((await count('deal', '/deals')).map((d) => [d.id, d]));
  console.log(`  listings of demo members: ${demo.length} (${demo.filter((l) => l.status === 'sold').length} sold)`);
  console.log(`  offers: ${offers.length}, deals: ${deals.size} (${[...deals.values()].filter((d) => d.status === 'completed').length} completed)`);
  let shown = false;
  for (let i = 0; i < 8 && !shown; i++) {
    const html = await fetch(SITE + '/featured').then((r) => r.text()).catch(() => '');
    shown = active.some((l) => html.includes(l.title.replaceAll('&', '&amp;')));
    if (!shown) await sleep(10000); // the page refreshes about once a minute
  }
  console.log('  the /featured page shows listings from the database: ' + (shown ? 'yes' : 'NOT YET, open ' + SITE + '/featured in a minute'));
  if (pictureMisses) console.log(`  ${pictureMisses} listings got a general category picture (Wikimedia was not reachable or had no match).`);
  console.log(`\nDone${skipped ? `, with ${skipped} offers skipped` : ''}. Demo logins are in .run/demo-logins.txt`);
}

main().catch((error) => { console.error('\nSeeding stopped: ' + error.message); process.exit(1); });
