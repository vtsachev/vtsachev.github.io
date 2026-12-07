// Cloudflare Worker "play-turn" (https://play-turn.ventsy.workers.dev).
// Kept here for reference; it is deployed from the Cloudflare dashboard, not from this repo.
// Hands short-lived Cloudflare TURN credentials to the /play/ page, with these guards:
//   0. Rate limits: 3 requests/minute per IP (RATE_IP), 10/minute overall (RATE_ALL), per Cloudflare location.
//   1. Turnstile: only a real browser on tsachev.us gets credentials.
//   2. Monthly cap: stops issuing once this month's TURN egress passes CAP_GB (fails closed).
//   3. Daily limit: at most DAILY_MAX credentials per UTC day (counted in KV; approximate).
//   4. Credentials expire after one hour.
//   5. Automatic shut-off: a timed check (cron, every 2 minutes) pauses issuing for the rest of the UTC day
//      once today's TURN egress passes DAILY_GB, or the month passes CAP_GB, or the manual stop key exists.
//      Usage is checked on every run, even while paused, and revoke runs before the key is deleted.
//      It also calls revoke on outstanding credentials, but tested 2026-12-05: a revoked credential could
//      still open new relay connections minutes later, so revoke is best-effort only. The reliable
//      cut-off for credentials already handed out is deleting the TURN key.
//   6. Key kill: when the automatic shut-off trips on usage, or the manual kill key exists, the timed
//      check deletes the TURN key itself through the Cloudflare API. The relay then stays off until a
//      new TURN key is created and TURN_KEY_ID / TURN_KEY_API_TOKEN are updated.
//      Tested 2026-12-05: the key was deleted (API 200), yet a credential issued before could still open
//      new relay connections at least 7 minutes later. Treat this as stopping new credentials for good,
//      not as an instant cut-off of ones already handed out.
// Secrets (Worker > Settings > Variables and Secrets):
//   TURN_KEY_ID, TURN_KEY_API_TOKEN   from Realtime > TURN Server
//   TURNSTILE_SECRET                  from Turnstile > play-turn widget
//   CF_ANALYTICS_TOKEN                API token with Account Analytics: Read
//   CF_REALTIME_TOKEN                 API token that can edit Realtime (Calls); used only to delete the TURN key
// Bindings (Worker > Settings > Bindings): LIMITS = KV namespace play-turn-limits;
//   RATE_IP = rate limiter 1001, 3 per 60 s; RATE_ALL = rate limiter 1002, 10 per 60 s
// Trigger (Worker > Settings > Trigger events): cron */2 * * * *
// Manual stop: add a key named  stop  (any value) to the play-turn-limits KV namespace; delete it to resume.
// Manual kill: add a key named  kill  (any value) there; the next timed check deletes the TURN key.
// Last resort: delete the TURN key in the dashboard.
const ACCOUNT_ID = 'c10bdc6181cf50e6dd8299c878a9a778';
const CAP_GB = 25; // board games use well under 1 MB each; this is far above real use, far below the 1 TB free tier
const TTL_SECONDS = 3600;
const DAILY_MAX = 30;
const DAILY_GB = 2;
const ALLOWED = /^https:\/\/tsachev\.us$/;
const HOSTS = ['tsachev.us'];
let usageCache = { at: 0, bytes: null };

async function egressBytes(env, from, to) {
  const query = 'query($a: String!, $f: Date!, $t: Date!) { viewer { accounts(filter: { accountTag: $a }) { callsTurnUsageAdaptiveGroups(limit: 1, filter: { date_geq: $f, date_leq: $t }) { sum { egressBytes } } } } }';
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { a: ACCOUNT_ID, f: from, t: to } })
  });
  const data = await res.json();
  if (!res.ok || data.errors) throw new Error('analytics');
  const groups = data.data.viewer.accounts[0].callsTurnUsageAdaptiveGroups;
  return groups.length ? groups[0].sum.egressBytes : 0;
}

const today = () => new Date().toISOString().slice(0, 10);

async function monthEgressBytes(env, fresh = false) {
  if (!fresh && Date.now() - usageCache.at < 300000 && usageCache.bytes !== null) return usageCache.bytes;
  const bytes = await egressBytes(env, today().slice(0, 8) + '01', today());
  usageCache = { at: Date.now(), bytes };
  return bytes;
}

async function isPaused(env) {
  const [stop, tripped] = await Promise.all([env.LIMITS.get('stop'), env.LIMITS.get('tripped:' + today())]);
  return stop !== null || tripped !== null;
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
    if (await isPaused(env)) return reply({ error: 'relay paused' }, 503);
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
    const dayKey = 'issued:' + today();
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
    const withUser = [].concat(data.iceServers || []).find(s => s && s.username);
    if (withUser) await env.LIMITS.put('cred:' + withUser.username, '1', { expirationTtl: TTL_SECONDS + 300 });
    // Browsers block port 53, so those URLs are dropped here (the page drops them too, for older Workers).
    const iceServers = [].concat(data.iceServers || [])
      .filter(s => s && s.urls)
      .map(s => ({ ...s, urls: [].concat(s.urls).filter(u => !/:53(\?|$)/.test(u)) }))
      .filter(s => s.urls.length > 0);
    return reply({ iceServers }, 200);
  },

  async scheduled(event, env) {
    if (!env.LIMITS || !env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return;
    // Usage is checked on every run, even while issuing is paused: a credential handed out before
    // the pause can still be relaying, and that must still trip the key kill. Fresh numbers, not the
    // 5-minute cache the fetch handler uses.
    if ((await env.LIMITS.get('tripped:' + today())) === null) {
      try {
        const [day, month] = await Promise.all([egressBytes(env, today(), today()), monthEgressBytes(env, true)]);
        if (day >= DAILY_GB * 1e9 || month >= CAP_GB * 1e9) {
          await env.LIMITS.put('tripped:' + today(), '1', { expirationTtl: 172800 });
          await env.LIMITS.put('pendingkill', env.TURN_KEY_ID);
        }
      } catch (e) {
        console.log('usage check failed', e?.message);
      }
    }
    let pending = await env.LIMITS.get('pendingkill');
    if ((await env.LIMITS.get('kill')) !== null) {
      pending = env.TURN_KEY_ID;
      await env.LIMITS.put('pendingkill', pending);
      await env.LIMITS.delete('kill');
    }
    // Revoke outstanding credentials first (best effort), while the key they belong to still exists.
    if (pending !== null || (await isPaused(env))) {
      const list = await env.LIMITS.list({ prefix: 'cred:', limit: 100 });
      for (const k of list.keys) {
        const user = encodeURIComponent(k.name.slice(5));
        const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/${user}/revoke`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}` }
        });
        console.log('revoke', k.name.slice(5, 17), r.status, (await r.text()).slice(0, 200));
        if (r.ok || r.status === 404) await env.LIMITS.delete(k.name);
      }
    }
    if (pending !== null) {
      if (pending !== env.TURN_KEY_ID) {
        await env.LIMITS.delete('pendingkill');
      } else if (!env.CF_REALTIME_TOKEN) {
        console.log('key kill wanted but CF_REALTIME_TOKEN is not set');
      } else {
        const d = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/calls/turn_keys/${env.TURN_KEY_ID}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${env.CF_REALTIME_TOKEN}` }
        });
        console.log('key kill', d.status, (await d.text()).slice(0, 200));
        if (d.ok || d.status === 404) await env.LIMITS.delete('pendingkill');
      }
    }
  }
};
