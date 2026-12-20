import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intentParser, parseIntent, ACTIONS } from '../intent.js';

const brain = { available: async () => true, model: () => 'llama3.2:1b' };

test('only known actions come back, with a short clean arg', () => {
  assert.deepEqual(parseIntent('{"action":"open_weather","arg":""}'), { action: 'open_weather', arg: '' });
  assert.deepEqual(parseIntent('Sure! {"action":"music_play","arg":"drake <b>"}'), { action: 'music_play', arg: 'drake b' });
  assert.equal(parseIntent('{"action":"buy_stock","arg":"NVDA"}'), null);
  assert.equal(parseIntent('{"action":"send_email"}'), null);
  assert.equal(parseIntent('not json'), null);
  assert.ok(!ACTIONS.some(a => /buy|sell|trade|send|delete|pay/.test(a)));
});

test('the local model answers first, Claude is the backup', async () => {
  let asked = 0;
  const fetchFn = async (u, o) => { asked++; return { json: async () => ({ message: { content: '{"action":"open_chess","arg":""}' } }) }; };
  const claude = { think: async () => { throw new Error('should not be asked'); } };
  assert.deepEqual(await intentParser({ fetchFn, brain, claude })('i wanna play a game of chess'), { action: 'open_chess', arg: '', from: 'local' });
  assert.equal(asked, 1);
  const down = async () => { throw new Error('ollama is off'); };
  const claude2 = { think: async p => { assert.match(p, /make it cozy/); return '{"action":"lights","arg":"dim the lights"}'; } };
  assert.deepEqual(await intentParser({ fetchFn: down, brain, claude: claude2 })('make it cozy in here'), { action: 'lights', arg: 'dim the lights', from: 'claude' });
  assert.deepEqual(await intentParser({ fetchFn: down, brain, claude: { think: async () => null } })('hello'), { action: 'none', arg: '' });
});
