import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { notesStore } from '../memory.js';
import { systemPrompt } from '../chat.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jn-')), 'data', 'notes.json');

test('remembers what you ask, keeps it after a restart, and forgets on request', () => {
  const file = tmp();
  let n = notesStore({ file });
  assert.equal(n.handle('hey jarvis remember that my favorite color is blue'), "Got it. I'll remember that your favorite color is blue.");
  assert.equal(n.handle("remember I'm going to the gym on Mondays"), "Got it. I'll remember that you are going to the gym on Mondays.");
  n = notesStore({ file }); // restart
  assert.equal(n.handle('what do you remember about me'), 'Here is what you asked me to remember: your favorite color is blue. you are going to the gym on Mondays.');
  assert.match(n.forTheAI(), /favorite color is blue/);
  assert.equal(n.handle('forget my favorite color'), 'Okay, I forgot that.');
  assert.equal(n.list().length, 1);
  assert.equal(n.handle('forget about pizza'), "I didn't have that saved.");
  assert.equal(n.handle('forget everything'), 'Done. I forgot everything you asked me to remember.');
  assert.equal(n.list().length, 0);
});

test('does not keep how much money or stock you have', () => {
  const n = notesStore({ file: tmp() });
  assert.match(n.handle('remember that I own 40 shares of NVDA'), /rather not keep/);
  assert.match(n.handle('remember I have $3000 saved'), /rather not keep/);
  assert.equal(n.list().length, 0);
});

test('leaves other questions alone', () => {
  const n = notesStore({ file: tmp() });
  for (const q of ['how is paper trading going', 'remind me in 10 minutes to stretch', 'what do you think about cats', 'what do you know about black holes'])
    assert.equal(n.handle(q), null, q);
});

test('the AI gets what you asked it to remember', () => {
  assert.match(systemPrompt('', new Date(), 'your dog is named Max'), /asked you to remember: your dog is named Max\./);
  assert.doesNotMatch(systemPrompt('', new Date(), ''), /asked you to remember/);
});
