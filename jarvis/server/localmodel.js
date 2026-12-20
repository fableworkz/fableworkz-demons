// Decides which local Ollama models Jarvis may use by itself.
// Some free setups (for example "rip", which builds a model called my-ai) pick versions with the safety
// training removed. Jarvis's local AI can open apps, play music and work the lights, so by default it only
// uses the makers' own (standard) models. If you set OLLAMA_MODEL in .env, that choice is yours and wins.

// Words that mark a model whose refusals were removed.
const UNSAFE = /heretic|heresy|uncensor|abliterat|unfilter|unchained|jailbr|nsfw|xortron|criminal|tainted|huihui|sompoa|deckard|paperwitch|paperblit|\bara\b|-ara-|evil|dark|lewd|rp-|roleplay/i;
// The makers' own model families (what rip calls "original").
const FAMILY = /^(gemma|codegemma|medgemma|llama|meta-llama|qwen|qwq|mistral|magistral|ministral|devstral|glm|phi|gpt-oss|apriel|seed-oss|minicpm|granite|olmo|deepseek|smollm|nanbeige)/i;

export function isStandard(name) {
  if (!name || UNSAFE.test(name)) return false;
  let n = String(name).replace(/^hf\.co\//i, '').replace(/:.*$/, '');
  const parts = n.split('/');
  n = parts[parts.length - 1].replace(/^(google|meta|qwen|mistralai|microsoft|openai|ibm|thudm|zai-org|bartowski|unsloth|lmstudio-community)[_-]/i, '');
  return FAMILY.test(n);
}

// my-ai is a copy of whatever rip installed. Look at what it was built from, and only call it standard
// when every clue says so.
export async function myAiIsStandard({ fetchFn, base, names }) {
  let text = '';
  try {
    const r = await fetchFn(`${base}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'my-ai' }), signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    const info = j.model_info || {};
    const bits = [j.details && j.details.parent_model, info['general.name'], info['general.basename'], info['general.finetune'],
      ...Object.keys(info).filter(k => /^general\.base_model\.\d+\.(name|repo_url)$/.test(k)).map(k => info[k]),
      ...String(j.modelfile || '').split(/\r?\n/).filter(l => /^\s*#?\s*FROM\s/i.test(l))];
    text = bits.filter(Boolean).join(' ');
  } catch { return false; }
  if (UNSAFE.test(text)) return false;
  // The models rip downloaded stay listed as hf.co/... next to my-ai. All of them must be standard.
  const pulled = names.filter(n => /^hf\.co\//i.test(n));
  if (pulled.some(n => !isStandard(n))) return false;
  const parent = (text.match(/hf\.co\/[^\s'"]+/i) || [])[0];
  if (parent) return isStandard(parent);
  const named = [];
  if (pulled.length) named.push(...pulled);
  return named.length > 0 || /gemma|llama|qwen|mistral|phi|glm|gpt-oss/i.test(text);
}
