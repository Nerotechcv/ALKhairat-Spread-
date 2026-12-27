// netlify/functions/read.mjs
const RULE = 'These images are enlarged overlapping tiles of one photo of a gas-turbine HMI page "Exhaust Temperatures". Above the bar graph are 24 small white boxes with temperatures in °C with exactly one decimal, in two staggered rows of 12. Transcribe digit by digit; the box border may cut the first digit. Never guess or estimate from bar heights: use null for any value you cannot read with certainty. Also read Exhaust Spread #1, #2, #3 from the "Combustion Data" table (null if not visible). ';
const ASK = [
  RULE + 'Reply with only JSON: {"lower":[12 numbers, lower row left to right],"upper":[12 numbers, upper row left to right],"spread":[#1,#2,#3]}',
  RULE + 'The lower row is sensors 1,3,5,...,23 left to right and the upper row is sensors 2,4,6,...,24. Go sensor by sensor from 1 to 24. Reply with only JSON: {"t":{"1":number, ... ,"24":number},"spread":[#1,#2,#3]}'
];
const out = (status, body) => Response.json(body, { status });

export default async (req) => {
  if (req.method === 'GET') return out(200, { ok: true });
  const { ACCESS_CODE, ANTHROPIC_API_KEY, ANTHROPIC_BASE_URL } = process.env;
  if (!ACCESS_CODE) return out(503, { code: 'no_access_code' });
  if (!ANTHROPIC_API_KEY) return out(503, { code: 'no_ai' });
  let b;
  try { b = await req.json(); } catch { return out(400, { code: 'bad_request' }); }
  if (String(b.code || '').trim() !== ACCESS_CODE.trim()) return out(401, { code: 'bad_code' });
  const imgs = b.images;
  if (!ASK[b.which] || !Array.isArray(imgs) || !imgs.length || imgs.length > 4 || imgs.some(i => typeof i !== 'string')) return out(400, { code: 'bad_request' });
  try {
    const r = await fetch((ANTHROPIC_BASE_URL || 'https://api.anthropic.com') + '/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(55000),
      headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-sonnet-5-6',
        max_tokens: 6000,
        output_config: { effort: 'low' },
        messages: [{ role: 'user', content: [
          ...imgs.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
          { type: 'text', text: ASK[b.which] }
        ] }]
      })
    });
    if (!r.ok) {
      console.error('AI', r.status, (await r.text()).slice(0, 500));
      return out(502, { code: r.status === 429 ? 'rate_limited' : 'ai_error', status: r.status });
    }
    const text = (await r.json()).content.filter(c => c.type === 'text').map(c => c.text).join('');
    return out(200, JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)));
  } catch (e) {
    console.error(e);
    return out(502, { code: e.name === 'TimeoutError' ? 'timeout' : 'unreadable' });
  }
};

export const config = {
  path: '/api/read',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};
