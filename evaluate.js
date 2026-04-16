// api/evaluate.js
// ─────────────────────────────────────────────────────────────
// LYCA 360 — Multi-Engine AI Proxy
// Supports: Anthropic Claude (primary) + OpenAI GPT-4o (fallback)
//
// VERCEL ENVIRONMENT VARIABLES — set in Vercel dashboard:
//
//   AI_ENGINE          = "anthropic" | "openai" | "auto"
//                        auto = tries Anthropic first, falls back to OpenAI
//
//   ANTHROPIC_API_KEY  = sk-ant-...  (from console.anthropic.com)
//   OPENAI_API_KEY     = sk-...      (from platform.openai.com)
//
// Switch engines anytime by changing AI_ENGINE in Vercel —
// no code changes needed, just redeploy.
// ─────────────────────────────────────────────────────────────

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')    return res.status(405).json({ error: 'Method not allowed' });

  const { model, max_tokens, system, messages } = req.body;
  const engine = (process.env.AI_ENGINE || 'anthropic').toLowerCase();

  // ── Call Anthropic Claude ─────────────────────────────────────
  const callAnthropic = async () => {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: model || 'claude-sonnet-4-20250514',
        max_tokens: max_tokens || 1000,
        system,
        messages,
      }),
    });
    if (!resp.ok) throw new Error(`Anthropic ${resp.status}`);
    const data = await resp.json();
    return {
      text:   data.content?.map(b => b.text || '').join('') || '',
      engine: 'anthropic',
      model:  data.model,
    };
  };

  // ── Call OpenAI GPT-4o ────────────────────────────────────────
  const callOpenAI = async () => {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        max_tokens: max_tokens || 1000,
        messages: [
          { role: 'system', content: system || '' },
          ...(messages || []),
        ],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI ${resp.status}`);
    const data = await resp.json();
    return {
      text:   data.choices?.[0]?.message?.content || '',
      engine: 'openai',
      model:  data.model,
    };
  };

  // ── Route to engine ───────────────────────────────────────────
  try {
    let result;

    if (engine === 'openai') {
      result = await callOpenAI();

    } else if (engine === 'anthropic') {
      result = await callAnthropic();

    } else {
      // AUTO — Anthropic first, GPT-4o as fallback
      try {
        result = await callAnthropic();
      } catch (e) {
        console.warn('Anthropic failed, switching to OpenAI:', e.message);
        result = await callOpenAI();
      }
    }

    // Always return Anthropic-shaped response so the
    // frontend works identically regardless of engine
    return res.status(200).json({
      content: [{ type: 'text', text: result.text }],
      _engine: result.engine,
      _model:  result.model,
    });

  } catch (error) {
    console.error('All engines failed:', error.message);
    return res.status(500).json({
      error:  'Evaluation failed on all configured engines',
      detail: error.message,
    });
  }
}
