// Pro: fill a Doxygen comment with AI, using the user's own Anthropic key or a local Ollama model.
// Only the selected declaration (and its body, if any) is sent, and only to the provider the user chose.
'use strict';

function prompt(source, skeleton) {
  return [
    'Write a Doxygen comment for the C/C++ declaration below by filling in the skeleton.',
    'Rules:',
    '- Describe only what the code actually does. Do not invent parameters, return values or behavior.',
    '- Keep every line, tag and parameter of the skeleton, in the same order and with the same comment markers; only add text after each tag.',
    '- @brief: one short sentence ending with a period.',
    '- Output ONLY the comment, starting with its opening marker and ending with its closing marker. No code fence, no extra text.',
    '',
    'Skeleton:',
    skeleton,
    '',
    'Code:',
    source,
  ].join('\n');
}

// Keep the first comment block in the model's reply (/** ... */, /*! ... */ or consecutive /// lines).
function extractComment(text) {
  const t = String(text || '').replace(/^```[a-z+]*\n?|```\s*$/gim, '').trim();
  const block = /\/\*[*!][\s\S]*?\*\//.exec(t);
  if (block) return block[0];
  const lines = t.split('\n').filter((l) => /^\s*\/\/[\/!]/.test(l));
  return lines.length ? lines.join('\n') : null;
}

async function viaAnthropic({ apiKey, model, source, skeleton, sdk }) {
  const Anthropic = sdk || require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey });
  const res = await client.beta.messages.create({
    model,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content: prompt(source, skeleton) }],
  });
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('The model declined this request.'), { code: 'refusal' });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return extractComment(text);
}

async function viaOllama({ url, model, source, skeleton, fetchImpl }) {
  const f = fetchImpl || fetch;
  const res = await f(`${url.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content: prompt(source, skeleton) }] }),
  });
  if (!res.ok) throw Object.assign(new Error(`Ollama returned HTTP ${res.status}`), { code: 'ollama' });
  const data = await res.json();
  return extractComment(data?.message?.content);
}

module.exports = { prompt, extractComment, viaAnthropic, viaOllama };
