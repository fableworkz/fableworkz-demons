import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, tidy } from '../ask.js';

const s = {
  marketOpen: true, symbols: ['ANT', 'NVDA'], prices: { ANT: 144.79, NVDA: 138.98 }, dayOpen: { ANT: 144.6, NVDA: 139 },
  championId: 'b', proposals: [],
  leaderboard: [
    { id: 'a', kind: 'momentum', returnPct: 0.4, value: 10040, startCash: 10000, holding: { ANT: 34 } },
    { id: 'b', kind: 'momentum', returnPct: 0, value: 10000, startCash: 10000, holding: {} },
    { id: 'c', kind: 'reversion', returnPct: -0.27, value: 9973, startCash: 10000, holding: { NVDA: 2 } },
  ],
};

test('misheard words are tidied', () => {
  assert.equal(tidy('hey Jarvis Halo House paper Trad'), 'how is paper trading');
  assert.equal(tidy('what do you mean are you not pay for training'), 'what do you mean are you not paper trading');
  assert.equal(tidy("what's Nvidia at"), 'what is nvda at');
});

test('everyday trading questions get plain answers', () => {
  for (const q of ['how is paper trading going', 'hey Jarvis Halo House paper Trad', 'what do you mean are you not pay for training']) {
    const r = answer(q, s);
    assert.match(r, /^Paper trading is going okay\. 1 of my 3 practice bots is making money and 1 is losing a little\./, q);
    assert.doesNotMatch(r, /not sure how to handle/);
  }
  assert.equal(answer("what's nvidia at", s), 'NVDA is at $138.98, about the same as this morning.');
  assert.match(answer('which bot is winning', s), /^The best one so far is a trend follower/);
  assert.match(answer('what are the bots holding', s), /^My top bot is holding nothing right now, it is waiting\. Right now 2 of my 3 bots own some stock\./);
  assert.match(answer('how much money did they make', s), /The best one has \$10,040\.00 now\. All 3 together are about even\./);
  assert.match(answer('what is paper trading', s), /^Paper trading means practice/);
  assert.match(answer('what can you do', s), /how are the practice bots doing/);
  assert.equal(answer('help me write an essay about dogs', s), null, 'a real question is not the help list');
  assert.match(answer("what's new", s), /New lately/);
  assert.equal(answer('tell me about dinosaurs', s), null);
  assert.match(answer('how is paper trading going', null), /isn't running/);
  assert.match(answer('how is paper trading going', { ...s, marketOpen: false }), /market is closed, so there are no live practice trades/);
  assert.match(answer('how is paper trading going', { ...s, marketOpen: false, practice: { sessions: 5, tested: 40 } }), /practicing on past prices: 5 sessions so far, 40 strategies tested/);
  assert.doesNotMatch(answer('how is paper trading going', { ...s, marketOpen: false }), /resting/);
});
