import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRegPath, expand, mergePath, freshEnv, workEnv } from '../winpath.js';

test('reads new PATH entries from the registry and adds them once', () => {
  const out = '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\AppData\\Local\\Microsoft\\WinGet\\Links;C:\\Tools\r\n';
  assert.equal(parseRegPath(out), '%USERPROFILE%\\AppData\\Local\\Microsoft\\WinGet\\Links;C:\\Tools');
  assert.equal(expand('%userprofile%\\x', { USERPROFILE: 'C:\\Users\\s' }), 'C:\\Users\\s\\x');
  assert.equal(mergePath('C:\\A;C:\\Tools\\', ['C:\\tools;C:\\B']), 'C:\\A;C:\\Tools\\;C:\\B');
  const env = freshEnv({ Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\s' }, { platform: 'win32', run: (cmd, args) => args[1].startsWith('HKCU') ? out : 'x' });
  assert.equal(env.Path, 'C:\\Windows;C:\\Users\\s\\AppData\\Local\\Microsoft\\WinGet\\Links;C:\\Tools');
});

test("Jarvis's own keys stay out of Claude Code's work", () => {
  const e = workEnv({ PATH: '/bin', ALPACA_KEY_ID: 'a', ALPACA_SECRET: 'b', SPOTIFY_CLIENT_ID: 'c', ANTHROPIC_API_KEY: 'k', HOME: '/h' }, { platform: 'linux' });
  assert.deepEqual(Object.keys(e).sort(), ['ANTHROPIC_API_KEY', 'HOME', 'PATH']);
});
