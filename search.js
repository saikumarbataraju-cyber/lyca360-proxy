// api/search.js
// ─────────────────────────────────────────────────────────────
// Google Custom Search proxy for Lyca 360
// Searches a candidate's name and returns results
//
// SETUP — Add these in Vercel Environment Variables:
//   GOOGLE_API_KEY       = your Google API key
//   GOOGLE_SEARCH_CX     = your Custom Search Engine ID
//
// HOW TO GET THESE (free, 100 searches/day):
// 1. Go to https://console.cloud.google.com
// 2. Create a project → Enable "Custom Search API"
// 3. Go to Credentials → Create API Key → copy it
// 4. Go to https://programmablesearchengine.google.com
// 5. Create a search engine → Search the entire web
// 6. Copy the "Search engine ID" (cx)
// ─────────────────────────────────────────────────────────────

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { name, context } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });

  try {
    const query = context ? `"${name}" ${context}` : `"${name}" professional`;
    const url = `https://www.googleapis.com/customsearch/v1?key=${process.env.GOOGLE_API_KEY}&cx=${process.env.GOOGLE_SEARCH_CX}&q=${encodeURIComponent(query)}&num=8`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.error) {
      return res.status(400).json({ error: data.error.message });
    }

    const results = (data.items || []).map(item => ({
      title: item.title,
      link: item.link,
      snippet: item.snippet,
      displayLink: item.displayLink,
    }));

    // Now ask Claude to analyse the search results
    const analysisPrompt = `You are a background check assistant for a staffing company. 
Analyse the following Google search results for the candidate: "${name}"
${context ? `They applied for: ${context}` : ""}

SEARCH RESULTS:
${results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.displayLink}\n   ${r.snippet}`).join('\n\n')}

Provide a concise professional background intelligence report. Output ONLY valid JSON:
{
  "online_presence": "<None | Minimal | Moderate | Strong>",
  "sentiment": "<Positive | Neutral | Mixed | Negative | Unknown>",
  "red_flags": ["<flag if any, else empty array>"],
  "positive_signals": ["<positive finding>"],
  "platforms_found": ["<LinkedIn>","<GitHub>","<Twitter>", etc],
  "summary": "<2-3 sentence professional summary of what search reveals>",
  "recommendation": "<Clear | Proceed with Caution | Investigate Further>"
}`;

    const aiResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 600,
        messages: [{ role: 'user', content: analysisPrompt }],
      }),
    });

    const aiData = await aiResponse.json();
    const aiText = aiData.content?.map(b => b.text || '').join('') || '';
    let analysis = {};
    try {
      analysis = JSON.parse(aiText.replace(/```json|```/g, '').trim());
    } catch {
      analysis = { summary: 'Could not parse AI analysis.', sentiment: 'Unknown', online_presence: 'Unknown' };
    }

    return res.status(200).json({ results, analysis, query });

  } catch (error) {
    console.error('Search error:', error);
    return res.status(500).json({ error: 'Search failed: ' + error.message });
  }
}
