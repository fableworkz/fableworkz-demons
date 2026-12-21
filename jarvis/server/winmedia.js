// What's playing, read from Windows itself (the same info as the media box that pops up when you press a volume key),
// with no Spotify request at all. Used while Spotify has asked Jarvis to wait, so the player still shows the song,
// and pause, play, next and previous still work. Works with the Spotify app, Jarvis's own player and most others.
// Only the fixed scripts below are run; nothing you say becomes part of them.
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const encoded = script => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]];

// PowerShell 5 (built into Windows 10 and 11) can use Windows' media controls through its WinRT bridge.
const PRELUDE = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(6000); $t.Result }
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$s = @($mgr.GetSessions()) | Where-Object { $_.SourceAppUserModelId -match 'spotify' } | Select-Object -First 1
if (-not $s) { $s = $mgr.GetCurrentSession() }
if (-not $s) { Write-Output 'NONE'; exit }
`;

const readScript = artFile => PRELUDE + `$p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$i = $s.GetPlaybackInfo(); $tl = $s.GetTimelineProperties()
$art = 0
if ($p.Thumbnail) { try {
  $rs = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  $st = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($rs); $fs = [System.IO.File]::Create('${artFile.replace(/'/g, "''")}'); $st.CopyTo($fs); $fs.Close(); $art = 1
} catch {} }
[pscustomobject]@{ title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; app = $s.SourceAppUserModelId; status = [string]$i.PlaybackStatus;
  pos = [int64]$tl.Position.TotalMilliseconds; dur = [int64]$tl.EndTime.TotalMilliseconds; at = [int64](([DateTimeOffset]$tl.LastUpdatedTime).ToUnixTimeMilliseconds()); art = $art } | ConvertTo-Json -Compress
`;

const ACTIONS = { pause: 'TryPauseAsync', resume: 'TryPlayAsync', next: 'TrySkipNextAsync', previous: 'TrySkipPreviousAsync' };
const actScript = method => PRELUDE + `$ok = Await ($s.${method}()) ([bool])
Write-Output ($(if ($ok) { 'OK' } else { 'NO' }))
`;

export function winMedia({ platform = os.platform(), root = null, exec = null, now = () => Date.now() } = {}) {
  const artFile = root ? path.join(root, 'data', 'nowplaying-art.img') : path.join(os.tmpdir(), 'jarvis-nowplaying-art.img');
  const run = exec || ((cmd, args) => new Promise(resolve => {
    let out = '';
    try {
      const p = spawn(cmd, args, { windowsHide: true });
      const t = setTimeout(() => { try { p.kill(); } catch {} resolve({ code: -1, out }); }, 12000);
      p.stdout && p.stdout.on('data', d => { out += d; });
      p.on('error', () => { clearTimeout(t); resolve({ code: -1, out }); });
      p.on('close', code => { clearTimeout(t); resolve({ code, out }); });
    } catch { resolve({ code: -1, out: '' }); }
  }));
  let last = null, lastAt = 0, inFlight = null, artKey = '', artVer = 0;

  async function read() {
    try { fs.mkdirSync(path.dirname(artFile), { recursive: true }); } catch {}
    const r = await run(...encoded(readScript(artFile)));
    const text = String(r.out || '').trim();
    if (!text || text === 'NONE') return null;
    let j; try { j = JSON.parse(text.split('\n').pop()); } catch { return null; }
    if (!j || !j.title) return null;
    const key = `${j.title}|${j.artist}`;
    if (j.art && key !== artKey) { artKey = key; artVer++; }
    const playing = j.status === 'Playing';
    // Windows notes when it last read the position; the song has moved on since then.
    const pos = Math.max(0, Number(j.pos) || 0) + (playing && j.at > 0 ? Math.max(0, now() - j.at) : 0);
    const dur = Math.max(0, Number(j.dur) || 0);
    return {
      connected: true, fromWindows: true, playing, progressMs: dur ? Math.min(dur, pos) : pos, durationMs: dur, at: now(),
      device: /spotify/i.test(j.app || '') ? 'Spotify app' : /chrome|edge|msedge/i.test(j.app || '') ? 'your browser' : 'this PC',
      item: { id: `win:${key}`, name: String(j.title), artists: String(j.artist || ''), album: String(j.album || ''), art: j.art ? `/api/music/winart?v=${artVer}` : null },
    };
  }

  return {
    // What's playing according to Windows, or null. Shared for 5 seconds, so the screen can't make it run more often.
    async now() {
      if (platform !== 'win32') return null;
      if (now() - lastAt < 5000) return last && last.playing ? { ...last, progressMs: Math.min(last.durationMs || Infinity, last.progressMs + (now() - last.at)), at: now() } : last;
      if (inFlight) return inFlight;
      inFlight = read().catch(() => null).then(v => { last = v; lastAt = now(); return v; }).finally(() => { inFlight = null; });
      return inFlight;
    },
    // pause, resume, next or previous through Windows. True when Windows did it.
    async act(what) {
      if (platform !== 'win32' || !ACTIONS[what]) return false;
      const r = await run(...encoded(actScript(ACTIONS[what])));
      lastAt = 0;
      return /OK/.test(String(r.out || ''));
    },
    artFile: () => (artKey ? artFile : null),
  };
}
