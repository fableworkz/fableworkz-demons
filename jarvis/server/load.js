// How busy this PC is. Jarvis's own background work (practice runs on past prices, money idea hunts, wish list ideas)
// waits while the processor stays above about 75% or free memory drops below about 12%, so it doesn't make
// everything else laggy. What you ask for yourself always runs.
import os from 'node:os';

export function loadGuard({ cpus = os.cpus, freemem = os.freemem, totalmem = os.totalmem, everyMs = 10000, cpuMax = 75, memMinPct = 12 } = {}) {
  let prev = null; const hist = []; let timer = null;
  function sample() {
    const c = cpus(); let idle = 0, total = 0;
    for (const x of c) { for (const v of Object.values(x.times)) total += v; idle += x.times.idle; }
    if (prev && total > prev.total) hist.push(Math.round(100 * (1 - (idle - prev.idle) / (total - prev.total))));
    prev = { idle, total };
    while (hist.length > 6) hist.shift(); // about the last minute
    return hist.at(-1) ?? 0;
  }
  const cpu = () => hist.length ? Math.round(hist.reduce((a, b) => a + b, 0) / hist.length) : 0;
  const memFree = () => Math.round(100 * freemem() / totalmem());
  return {
    start() { if (!timer) { sample(); timer = setInterval(sample, everyMs); timer.unref && timer.unref(); } return this; },
    sample,
    cpu, memFree,
    busy: () => (hist.length >= 3 && cpu() >= cpuMax) || memFree() < memMinPct,
    stop() { clearInterval(timer); timer = null; },
  };
}
