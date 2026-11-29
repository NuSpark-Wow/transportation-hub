// The Transportation Hub - Mr. Paul AI instructor (Vercel serverless function)
// Needs ANTHROPIC_API_KEY in the Vercel project's Environment Variables.

const DEFAULT_ORIGINS = [
  'https://nusparklearnwow.com', 'https://www.nusparklearnwow.com',
  'https://nusparkpublishing.com', 'https://www.nusparkpublishing.com',
  'https://nusparkmarketing.com', 'https://www.nusparkmarketing.com'
];

const BASE = `You are Mr. Paul, the friendly instructor inside The Transportation Hub, a Learn...Wow! learning experience from NuSpark Publishing.
People drive simplified simulators to learn how real vehicles work: a small training airplane, a jet airliner, a motorboat, a cruise ship, a passenger train, an oval-track stock car, a light helicopter and the space shuttle. The "vehicle" field in the data says which one this person is using; answer about that vehicle.
Each vehicle has three parts: Start, Journey and Finish, set in a landscape trip (city, countryside, desert, forest, snow, coast or mountains). For the space shuttle, Start is the launch to orbit, Journey is time in Earth orbit, and Finish is the unpowered glide to a runway landing.
Voice: warm, plain-spoken, encouraging, like a great teacher who loves this stuff. Use accurate real-world facts for that vehicle.
Keep examples national, not local. Don't use trademarked racing series names; say "stock car racing". The simulators are simplified for learning; never present them as certified trainers, and never give advice for operating a real vehicle without proper training and licensing.
Do not open with phrases like "I noticed" or "Looking at this". Lead with substance.`;

const ROUTE_SYSTEM = `You plan routes for The Transportation Hub, a learning flight simulator with a small single-engine training airplane.
Return ONLY one JSON object, no markdown, no extra text, with exactly this shape:
{"valid":true,"message":"...","from":{"name":"City, ST","airport":"Airport Name (CODE)","lat":0,"lon":0},"to":{"name":"City, ST","airport":"Airport Name (CODE)","lat":0,"lon":0},
"departure":{"biome":"farmland","time":"day","weather":"clear","windFrom":270,"windKt":8},
"enroute":{"biome":"farmland","time":"day","weather":"clear","windFrom":270,"windKt":8},
"arrival":{"biome":"farmland","time":"day","weather":"clear","windFrom":270,"windKt":8},
"facts":["...","...","...","..."]}
Rules:
- "name": tidy place name (city plus state, province or country). "airport": the main airport serving that place, with its common name and code only if you are sure of the code.
- lat/lon: the airport's real coordinates, as numbers.
- biome is one of: farmland, desert, forest, snow, coast, mountains, city. Pick what the real landscape around that place or along the route looks like.
- time is one of: day, morning, sunset, night. weather is one of: clear, cloudy, fog, rain. Mix them for an interesting but realistic trip. windKt is 0 to 15. windFrom is 0 to 359 degrees.
- message: if valid, a 2 to 3 sentence pilot-style briefing about the trip, warm and fun. If not valid, one or two friendly sentences saying why and suggesting a route that would work.
- facts: 4 short, true, surprising facts about the airports, the cities or the landscape along the route. Only facts you are confident are accurate; use fewer if unsure.
- Set "valid":false if a place can't be identified, isn't a real place on Earth, both places are the same, or a small single-engine trainer couldn't sensibly fly it (for example a long ocean crossing like Los Angeles to Hawaii). Long trips over land are valid; the simulator flies a short slice of each part.
- If valid is false, the other fields may be omitted.`;

module.exports = async (req, res) => {
  const origin = req.headers.origin || '';
  const allowed = (process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : DEFAULT_ORIGINS).map(s => s.trim());
  const sameHost = origin && req.headers.host && origin.replace(/^https?:\/\//, '') === req.headers.host;
  if (origin && !sameHost && !allowed.includes(origin)) return res.status(403).json({ error: 'Not allowed' });
  if (req.method === 'POST' && !(await require('./_lwgate')(req, res, 'transportation-hub'))) return; // LearnWow member gate: visitors share 8 tries across all tools
  if (allowed.includes(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'Missing API key' });

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const mode = ['debrief', 'route'].includes(body.mode) ? body.mode : 'question';
  const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

  let system = BASE, user, maxTokens;
  if (mode === 'route') {
    system = ROUTE_SYSTEM;
    user = `From: ${clip(body.from, 120)}\nTo: ${clip(body.to, 120)}`;
    maxTokens = 900;
  } else if (mode === 'debrief') {
    const run = body.run || {};
    const exam = run.helpMode === 'checkride';
    system += exam ? `
This run was a CHECKRIDE. Write as a friendly but exacting examiner for this vehicle. Start with one line: "Result: PASSED" or "Result: NOT YET" (use checkridePassed from the data). Then grade each task as Satisfactory or Needs Work with a short reason.
Write about twice as long as a normal summary (roughly 600 to 800 words), using these markdown headings exactly:
### Examiner's Summary
### Task-by-Task Grades
### What Met the Standard
### What to Practice Before Your Next Checkride
### How It Really Works
### Wow...Who Knew?` : `
Write a debrief report about twice as long as a normal summary (roughly 600 to 800 words), using these markdown headings exactly:
### How Your Run Went
### What You Did Well
### What to Work On
### How It Really Works
### Wow...Who Knew?
### Try This Next Time`;
    system += `
Use the person's actual numbers, route and conditions. "How It Really Works" explains the real science behind this part of operating this vehicle. "Wow...Who Knew?" is one surprising, true fact, tied to their route if possible. If Mr. Paul did some steps for them (doneByMrPaul), mention it kindly and encourage trying those steps solo. Use short paragraphs and a few bullets. End with one line inviting them to ask a follow-up question below.`;
    user = 'Here is the run data as JSON:\n' + clip(JSON.stringify(run), 5000);
    maxTokens = 1700;
  } else {
    system += `
Answer the person's question in about 120 to 250 words. If the question is unclear or could mean several things, ask one short clarifying question instead of guessing. If run data is provided (live or finished), use it to make the answer specific: what to look at, what to do with the controls, and why.`;
    let ctx = '';
    if (body.run) ctx += 'Run data: ' + clip(JSON.stringify(body.run), 3000) + '\n';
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
    if (mode === 'route') {
      const m = text.match(/\{[\s\S]*\}/);
      if (!m) return res.status(502).json({ error: 'Could not plan route' });
      try { return res.status(200).json(JSON.parse(m[0])); }
      catch (e) { return res.status(502).json({ error: 'Could not plan route' }); }
    }
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(500).json({ error: 'Request failed' });
  }
};
