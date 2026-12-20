// Voice detector: tells when you're talking and when you've stopped, so Jarvis can answer as soon as you finish
// instead of waiting for Chrome to be sure. It uses Silero VAD (github.com/snakers4/silero-vad), a small open model,
// in the same way as github.com/ricky0123/vad: 512-sample frames at 16 kHz, plus the last 64 samples of the frame before.
// Works with onnxruntime in the browser (onnxruntime-web). It only runs while Jarvis is listening for what you want.

const FRAME = 512, CONTEXT = 64;

export async function createVad(ort, modelBytes) {
  let session;
  try { session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'], intraOpNumThreads: 1, interOpNumThreads: 1 }); }
  catch { session = await ort.InferenceSession.create(modelBytes); }
  const sr = new ort.Tensor('int64', [16000n]);
  let state, context, pending = new Float32Array(0), last = 0;
  const reset = () => { state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]); context = new Float32Array(CONTEXT); pending = new Float32Array(0); last = 0; };
  reset();
  // chunk: Float32Array of int16-scale samples (as the "Hey Jarvis" ear has them). Returns the newest chance of speech, 0 to 1.
  async function feed(chunk) {
    const all = new Float32Array(pending.length + chunk.length);
    all.set(pending, 0); for (let i = 0; i < chunk.length; i++) all[pending.length + i] = chunk[i] / 32768;
    let at = 0;
    while (all.length - at >= FRAME) {
      const frame = all.subarray(at, at + FRAME); at += FRAME;
      const input = new Float32Array(CONTEXT + FRAME); input.set(context, 0); input.set(frame, CONTEXT);
      context = frame.slice(-CONTEXT);
      const out = await session.run({ input: new ort.Tensor('float32', input, [1, input.length]), state, sr });
      if (out.stateN) state = out.stateN;
      const p = out.output && out.output.data && out.output.data[0];
      if (typeof p === 'number') last = p;
    }
    pending = all.slice(at);
    return last;
  }
  return { feed, reset };
}

// Turns the chances into "talking" and "quiet", with a little stickiness so a short breath isn't the end of a sentence.
export function voiceState({ on = 0.5, off = 0.35 } = {}) {
  let talking = false, lastVoice = 0, heardAny = false;
  return {
    push(p, now = Date.now()) {
      if (p >= on) { talking = true; lastVoice = now; heardAny = true; }
      else if (p < off) talking = false;
      else if (talking) lastVoice = now;
      return talking;
    },
    talking: () => talking,
    quietFor: (now = Date.now()) => heardAny ? now - lastVoice : Infinity,
    reset() { talking = false; lastVoice = 0; heardAny = false; },
  };
}
