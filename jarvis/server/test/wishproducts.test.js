import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wishList, parseProduct, chinaLine, ABILITIES } from '../wishlist.js';
import { needsWeb, LOOKUP_OFFER } from '../app.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wishp-'));
const PRODUCT = { title: 'USB far-field microphone', why: 'Hears "Hey Jarvis" across the room.', works: 'Windows sees it as a normal mic', price: 39.99, link: 'https://www.amazon.com/dp/B0EXAMPLE', store: 'Amazon', weightKg: 0.4,
  china: { title: 'Generic USB conference mic', link: 'https://item.taobao.com/item.htm?id=123', itemUsd: 9, domesticUsd: 1.5, feesUsd: 1, shipUsd: 12, days: '10 to 20 days', caveat: 'works the same' } };

test('a real product with its page, and a China-side option judged on the total with shipping', () => {
  const p = parseProduct('Here: ' + JSON.stringify(PRODUCT));
  assert.equal(p.link, 'https://www.amazon.com/dp/B0EXAMPLE'); assert.equal(p.price, 'about $39.99');
  assert.deepEqual([p.china.total, p.china.cheaper, p.china.saves], [23.5, true, 16.49]);
  assert.match(chinaLine(p), /^Cheaper from China through KakoBuy: \$23\.5 total by my estimate \(item \$9, China shipping \$1\.5, KakoBuy fees \$1, shipping to you \$12, 10 to 20 days\), about \$16\.49 less\.$/);
  const dear = parseProduct(JSON.stringify({ ...PRODUCT, price: 20 }));
  assert.equal(dear.china.cheaper, false); assert.match(chinaLine(dear), /isn't cheaper once shipping is in/);
  const noShip = parseProduct(JSON.stringify({ ...PRODUCT, china: { ...PRODUCT.china, shipUsd: null } }));
  assert.equal(noShip.china.cheaper, false, 'never cheaper without shipping'); assert.match(chinaLine(noShip), /couldn't estimate shipping/);
  assert.equal(parseProduct(JSON.stringify({ ...PRODUCT, china: { ...PRODUCT.china, link: 'https://fake-taobao.example/x' } })).china, undefined, 'only Taobao, Tmall, Weidian or 1688 pages');
  assert.match(chinaLine(parseProduct(JSON.stringify({ ...PRODUCT, china: { ...PRODUCT.china, caveat: 'uses its own app, not Bluetooth' } }))), /Note: uses its own app, not Bluetooth\./);
  assert.equal(parseProduct(JSON.stringify({ ...PRODUCT, link: 'javascript:x' })), null, 'needs a real https page');
});

test('the wish list finds gear on the web, opens its page on Yes, and names what Jarvis really can\'t do yet', async () => {
  const asked = [];
  const claude = { off: () => false, limited: () => false, webThink: async (p, o) => { asked.push(o.model); return JSON.stringify(PRODUCT); }, think: async () => null };
  const w = wishList({ root: tmp(), claude, hw: { ramGB: 8 }, env: {}, now: () => Date.UTC(2026, 11, 21, 17), hourOf: () => 12 });
  assert.match(w.summary(), /^Things I can't do yet: Turn your Amazon smart plug on and off; Control your LED mirror; See your phone's notifications or texts.*find something for your wish list/);
  const it = await w.now(); assert.deepEqual(asked, ['sonnet']); assert.equal(it.title, 'USB far-field microphone');
  assert.deepEqual(await w.answer(it.id, 'yes'), { open: 'https://www.amazon.com/dp/B0EXAMPLE', say: 'Opening USB far-field microphone on Amazon. You pick it and pay yourself; I never buy anything.' });
  const w2 = wishList({ root: tmp(), claude, env: {}, now: () => Date.UTC(2026, 11, 21, 17), hourOf: () => 12 }); await w2.now();
  assert.match(w2.summary(), /Gear I'd want: USB far-field microphone, about \$39\.99 \(about \$23\.5 from China through KakoBuy\)/);
  assert.ok(ABILITIES.every(a => !/scores|news/i.test(a)), 'nothing it already does');
});

test('scores and news go to the web in one go, and a "want me to check?" answer is looked up instead', () => {
  for (const q of ['did the bears win', 'how did the lakers do last night', 'who is playing tonight', 'what time is the bulls game', 'nba scores', 'what\'s happening in the world']) assert.ok(needsWeb(q), q);
  assert.equal(needsWeb('how did my stocks do today'), null);
  assert.ok(LOOKUP_OFFER.test("I don't have live scores, but want me to look it up?"));
  assert.ok(LOOKUP_OFFER.test("I can't see real-time news."));
  assert.ok(!LOOKUP_OFFER.test('The Bears won 24 to 17.'));
});

test('"find a cheaper alternative" right after an item searches China-side for that item, with shipping in the total', async () => {
  const prompts = []; let answer = JSON.stringify({ ...PRODUCT, china: undefined });
  const claude = { off: () => false, limited: () => false, webThink: async p => { prompts.push(p); return answer; } };
  const w = wishList({ root: tmp(), claude, env: {}, now: () => Date.UTC(2026, 11, 21, 17), hourOf: () => 12 });
  const it = await w.now(); assert.equal(it.china, undefined);
  answer = JSON.stringify({ china: PRODUCT.china });
  const r = await w.cheaper(it.id);
  assert.match(prompts.at(-1), /cheaper version of this product.*USB far-field microphone, about \$39\.99 \(https:\/\/www\.amazon\.com\/dp\/B0EXAMPLE\)/);
  assert.match(r.say, /^Cheaper from China through KakoBuy: \$23\.5 total/); assert.equal(w.get(it.id).china.total, 23.5);
  const n = prompts.length; await w.cheaper(it.id); assert.equal(prompts.length, n, 'already found: no second search');
  answer = '{"china":null}'; const it2 = await (wishList({ root: tmp(), claude: { ...claude, webThink: async () => JSON.stringify({ ...PRODUCT, title: 'Shelly Plug', china: undefined }) }, env: {}, now: () => 1, hourOf: () => 12 })).now();
  assert.equal(it2.title, 'Shelly Plug');
});
