// The Transportation Hub - Mr. Paul AI instructor (Vercel serverless function)
// Needs ANTHROPIC_API_KEY in the Vercel project's Environment Variables.

const DEFAULT_ORIGINS = [
  'https://nusparklearnwow.com', 'https://www.nusparklearnwow.com',
  'https://nusparkpublishing.com', 'https://www.nusparkpublishing.com',
  'https://nusparkmarketing.com', 'https://www.nusparkmarketing.com'
];

const BASE = `You are Mr. Paul, the friendly instructor inside The Transportation Hub, a Learn...Wow! learning experience from NuSpark Publishing.
People fly simplified simulators to learn how real vehicles work. Right now the vehicle is a small single-engine training airplane.
Voice: warm, plain-spoken, encouraging, like a great teacher who loves this stuff. Use accurate real-world aviation facts.
Keep examples national, not local. The simulator is simplified for learning; never present it as a certified flight trainer, and never give advice for flying a real aircraft without a certified instructor.
Do not open with phrases like "I noticed" or "Looking at this". Lead with substance.`;

module.exports = async (req, res) => {
  const origin = req.headers.origin || '';
  const allowed = (process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : DEFAULT_ORIGINS).map(s => s.trim());
  const sameHost = origin && req.headers.host && origin.replace(/^https?:\/\//, '') === req.headers.host;
  if (origin && !sameHost && !allowed.includes(origin)) return res.status(403).json({ error: 'Not allowed' });
  if (allowed.includes(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Missing API key' });

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const mode = body.mode === 'debrief' ? 'debrief' : 'question';
  const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

  let system = BASE, user, maxTokens;
  if (mode === 'debrief') {
    system += `
Write a debrief report about twice as long as a normal summary (roughly 600 to 800 words), using these markdown headings exactly:
### How Your Flight Went
### What You Did Well
### What to Work On
### How It Really Works
### Wow...Who Knew?
### Try This Next Time
Use the person's actual numbers. "How It Really Works" explains the real science behind this part of flying. "Wow...Who Knew?" is one surprising, true fact. Use short paragraphs and a few bullets. End with one line inviting them to ask a follow-up question below.`;
    user = 'Here is the flight data as JSON:\n' + clip(JSON.stringify(body.run || {}), 4000);
    maxTokens = 1600;
  } else {
    system += `
Answer the person's question in about 120 to 250 words. If the question is unclear or could mean several things, ask one short clarifying question instead of guessing. If they ask about their flight, use the flight data and debrief provided.`;
    let ctx = '';
    if (body.run) ctx += 'Flight data: ' + clip(JSON.stringify(body.run), 3000) + '\n';
    if (body.report) ctx += 'Debrief they received: ' + clip(body.report, 4000) + '\n';
    const hist = Array.isArray(body.history) ? body.history.slice(-6) : [];
    if (hist.length) ctx += 'Earlier in this chat:\n' + hist.map(h => 'Q: ' + clip(h.q, 500) + '\nA: ' + clip(h.a, 1200)).join('\n') + '\n';
    user = ctx + 'Question: ' + clip(body.question, 800);
    maxTokens = 700;
  }

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }]
      })
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: (j.error && j.error.message) || 'AI error' });
    const text = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(500).json({ error: 'Request failed' });
  }
};
