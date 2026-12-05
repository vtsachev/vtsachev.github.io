// Cloudflare Worker "play-turn" (https://play-turn.ventsy.workers.dev).
// Kept here for reference; it is deployed from the Cloudflare dashboard, not from this repo.
// Hands short-lived Cloudflare TURN credentials to the /play/ page, with these guards:
//   0. Rate limits: 3 requests/minute per IP (RATE_IP), 10/minute overall (RATE_ALL), per Cloudflare location.
//   1. Turnstile: only a real browser on tsachev.us gets credentials.
//   2. Monthly cap: stops issuing once this month's TURN egress passes CAP_GB (fails closed).
//   3. Daily limit: at most DAILY_MAX credentials per UTC day (counted in KV; approximate).
//   4. Credentials expire after one hour.
// Secrets (Worker > Settings > Variables and Secrets):
//   TURN_KEY_ID, TURN_KEY_API_TOKEN   from Realtime > TURN Server
//   TURNSTILE_SECRET                  from Turnstile > play-turn widget
//   CF_ANALYTICS_TOKEN                API token with Account Analytics: Read
// Bindings (Worker > Settings > Bindings): LIMITS = KV namespace play-turn-limits;
//   RATE_IP = rate limiter 1001, 3 per 60 s; RATE_ALL = rate limiter 1002, 10 per 60 s
// Kill switch: delete the TURN key in the dashboard.
const ACCOUNT_ID = 'c10bdc6181cf50e6dd8299c878a9a778';
const CAP_GB = 500;
const TTL_SECONDS = 3600;
const DAILY_MAX = 100;
const ALLOWED = /^https:\/\/tsachev\.us$/;
const HOSTS = ['tsachev.us'];
let usageCache = { at: 0, bytes: null };

async function monthEgressBytes(env) {
  if (Date.now() - usageCache.at < 300000 && usageCache.bytes !== null) return usageCache.bytes;
  const now = new Date();
  const from = now.toISOString().slice(0, 8) + '01';
  const to = now.toISOString().slice(0, 10);
  const query = 'query($a: String!, $f: Date!, $t: Date!) { viewer { accounts(filter: { accountTag: $a }) { callsTurnUsageAdaptiveGroups(limit: 1, filter: { date_geq: $f, date_leq: $t }) { sum { egressBytes } } } } }';
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { a: ACCOUNT_ID, f: from, t: to } })
  });
  const data = await res.json();
  if (!res.ok || data.errors) throw new Error('analytics');
  const groups = data.data.viewer.accounts[0].callsTurnUsageAdaptiveGroups;
  const bytes = groups.length ? groups[0].sum.egressBytes : 0;
  usageCache = { at: Date.now(), bytes };
  return bytes;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED.test(origin) ? origin : 'https://tsachev.us',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
      'Cache-Control': 'no-store'
    };
    const reply = (body, status) => Response.json(body, { status, headers: cors });
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST' || !ALLOWED.test(origin)) return reply({ error: 'forbidden' }, 403);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN || !env.TURNSTILE_SECRET || !env.CF_ANALYTICS_TOKEN || !env.LIMITS || !env.RATE_IP || !env.RATE_ALL) return reply({ error: 'not configured' }, 503);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const perIp = await env.RATE_IP.limit({ key: ip });
    if (!perIp.success) return reply({ error: 'too many requests' }, 429);
    const overall = await env.RATE_ALL.limit({ key: 'all' });
    if (!overall.success) return reply({ error: 'busy, try again shortly' }, 429);
    let token = '';
    try { token = (await request.json()).token || ''; } catch {}
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip })
    }).then(r => r.json()).catch(() => ({}));
    if (!check.success || !HOSTS.includes(check.hostname)) return reply({ error: 'bot check failed' }, 403);
    let used;
    try { used = await monthEgressBytes(env); } catch { return reply({ error: 'usage unavailable' }, 503); }
    if (used >= CAP_GB * 1e9) return reply({ error: 'monthly cap reached' }, 503);
    const dayKey = 'issued:' + new Date().toISOString().slice(0, 10);
    const issued = parseInt((await env.LIMITS.get(dayKey)) || '0', 10);
    if (issued >= DAILY_MAX) return reply({ error: 'daily limit reached' }, 503);
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS })
    });
    if (!res.ok) return reply({ error: 'turn upstream ' + res.status }, 502);
    const data = await res.json();
    await env.LIMITS.put(dayKey, String(issued + 1), { expirationTtl: 172800 });
    return reply({ iceServers: data.iceServers }, 200);
  }
};
