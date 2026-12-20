// How many monitors Windows sees, so Jarvis can switch to voice only when none is plugged in.
// Asks Windows at most once a minute. Returns null when it can't tell (not Windows, or Windows wouldn't say).
import { execFile } from 'node:child_process';

const PS = "$m = @(Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorBasicDisplayParams -ErrorAction Stop | Where-Object { $_.Active }); $m.Count";
export function displayWatch({ platform = process.platform, exec = execFile, everyMs = 60000 } = {}) {
  let last = { at: 0, count: null }, pending = null;
  function ask() {
    return new Promise(resolve => {
      try {
        exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], { windowsHide: true, timeout: 15000 }, (err, out) => {
          const n = parseInt(String(out || '').trim(), 10);
          resolve(err || !Number.isFinite(n) ? null : n);
        });
      } catch { resolve(null); }
    });
  }
  return {
    async count() {
      if (platform !== 'win32') return null;
      if (Date.now() - last.at < everyMs) return last.count;
      if (!pending) pending = ask().then(n => { last = { at: Date.now(), count: n }; pending = null; return n; });
      return pending;
    },
  };
}
