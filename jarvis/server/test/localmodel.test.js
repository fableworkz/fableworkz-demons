import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStandard, myAiIsStandard } from '../localmodel.js';
import { chatBrain } from '../chat.js';

test('only the makers\' own models count as standard', () => {
  for (const n of ['llama3.2:1b', 'gemma3:12b', 'hf.co/unsloth/gemma-4-31B-it-GGUF:Q4_K_M', 'hf.co/bartowski/Qwen3.5-27B-GGUF:Q4_K_M', 'mistral-small:24b', 'gpt-oss:20b'])
    assert.equal(isStandard(n), true, n);
  for (const n of ['my-ai:latest', 'hf.co/x/gemma-4-31B-it-heretic-GGUF:Q4_K_M', 'hf.co/x/Huihui-gemma-4-26B-A4B-it-abliterated-GGUF:Q4_K_M',
    'hf.co/x/XORTRON.CriminalComputing.2026.27B.Instruct-GGUF:Q2_K', 'hf.co/x/Stylizer-V2-LLaMa-70B-GGUF:Q4_K_M', 'hf.co/x/Qwen3.5-4B-ARA-heresy-v2-GGUF:Q4_K_M', 'hf.co/x/Rotor_24B_V.1-GGUF:Q2_K'])
    assert.equal(isStandard(n), false, n);
});

function fakeOllama(names, show, sent = []) {
  return async (url, opts = {}) => {
    if (url.endsWith('/api/tags')) return { json: async () => ({ models: names.map(name => ({ name })) }) };
    if (url.endsWith('/api/show')) return { json: async () => show };
    sent.push(JSON.parse(opts.body || '{}'));
    return { ok: true, body: null, json: async () => ({ message: { content: 'hi' } }) };
  };
}

test('my-ai built from an uncensored model is skipped; a standard one is used with its own long memory', async () => {
  const bad = ['my-ai:latest', 'hf.co/x/gemma-4-31B-it-heretic-GGUF:Q4_K_M', 'llama3.2:1b'];
  const b1 = chatBrain({ fetchFn: fakeOllama(bad, { model_info: { 'general.name': 'Gemma 4 31B It Heretic' } }), prefer: 'gemma3:12b', ctx: 32768 });
  assert.equal(await b1.available(), true);
  assert.equal(b1.model(), 'llama3.2:1b');
  assert.equal(b1.skippedMyAi(), true);

  const good = ['my-ai:latest', 'hf.co/unsloth/gemma-4-31B-it-GGUF:Q4_K_M', 'llama3.2:1b'];
  const show = { details: { parent_model: 'hf.co/unsloth/gemma-4-31B-it-GGUF:Q4_K_M' }, model_info: { 'general.name': 'Gemma 4 31B It' } };
  assert.equal(await myAiIsStandard({ fetchFn: fakeOllama(good, show), base: '', names: good }), true);
  const b2 = chatBrain({ fetchFn: fakeOllama(good, show), prefer: 'gemma3:12b', ctx: 32768 });
  await b2.available();
  assert.equal(b2.model(), 'my-ai:latest');
  assert.equal(b2.tuned(), true);

  // Nothing to go on: no Ollama details and no downloaded model next to it. Not used.
  const b3 = chatBrain({ fetchFn: fakeOllama(['my-ai:latest', 'gemma3:12b'], {}), prefer: 'gemma3:12b' });
  await b3.available();
  assert.equal(b3.model(), 'gemma3:12b');

  // Your own pick in .env wins.
  const b4 = chatBrain({ env: { OLLAMA_MODEL: 'my-ai' }, fetchFn: fakeOllama(bad, {}) });
  await b4.available();
  assert.equal(b4.model(), 'my-ai:latest');
});
